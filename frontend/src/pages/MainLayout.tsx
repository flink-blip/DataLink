import { useEffect, useState } from 'react'
import { Layout, Menu, Dropdown, Avatar, Tag, Modal, Form, Input, App as AntdApp } from 'antd'
import {
  DashboardOutlined,
  ConsoleSqlOutlined,
  DatabaseOutlined,
  AuditOutlined,
  UserOutlined,
  LogoutOutlined,
  KeyOutlined,
  TeamOutlined,
  ApiOutlined,
} from '@ant-design/icons'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'

const { Header, Sider, Content } = Layout

export default function MainLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { message } = AntdApp.useApp()
  const user = JSON.parse(localStorage.getItem('datalink-user') || '{}')
  const [collapsed, setCollapsed] = useState(false)
  const [pwdOpen, setPwdOpen] = useState(false)
  const [pwdForm] = Form.useForm()

  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 220)
    return () => clearTimeout(t)
  }, [collapsed])

  function logout() {
    localStorage.removeItem('datalink-token')
    localStorage.removeItem('datalink-user')
    navigate('/login')
  }

  async function changePwd() {
    const v = await pwdForm.validateFields()
    if (v.newPassword !== v.confirmPassword) {
      message.error('两次输入的新密码不一致')
      return
    }
    if (v.newPassword === v.oldPassword) {
      message.error('新密码不能与原密码相同')
      return
    }
    await api.changeOwnPassword(v.oldPassword, v.newPassword)
    message.success('密码已修改，下次登录请使用新密码')
    pwdForm.resetFields()
    setPwdOpen(false)
  }

  const role = (user.role || '').toUpperCase()
  const isAdmin = role === 'ADMIN'
  const canSeeDashboard = role === 'ADMIN' || role === 'DBA' || role === 'AUDITOR'

  const items = [
    ...(canSeeDashboard ? [{ key: '/dashboard', icon: <DashboardOutlined />, label: '概览' }] : []),
    { key: '/sql',         icon: <ConsoleSqlOutlined />,   label: 'SQL 编辑器' },
    { key: '/redis',       icon: <ApiOutlined />,          label: 'Redis 控制台' },
    { key: '/datasources', icon: <DatabaseOutlined />,     label: '数据源' },
    { key: '/audit',       icon: <AuditOutlined />,        label: '审计日志' },
    ...(isAdmin ? [{ key: '/users', icon: <TeamOutlined />, label: '用户管理' }] : []),
  ]

  return (
    <Layout style={{ height: '100vh', minWidth: 0 }}>
      <Sider
        width={232}
        collapsedWidth={64}
        theme="dark"
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        breakpoint="lg"
        trigger={null}
        style={{ borderRight: '1px solid #1f2024', position: 'relative' }}
      >
        <div className="dl-sidebar-logo">
          <div className="mark" />
          {!collapsed && (
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <span className="name">DataLink</span>
              <span className="beta">v1</span>
            </div>
          )}
        </div>
        {!collapsed && <div className="dl-section-title">主导航</div>}
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[location.pathname]}
          items={items}
          onClick={(e) => navigate(e.key)}
          style={{ background: 'transparent', border: 'none' }}
          inlineCollapsed={collapsed}
        />
        {!collapsed && (
          <div style={{
            position: 'absolute', bottom: 16, left: 16, right: 16,
            color: 'rgba(255,255,255,0.4)', fontSize: 11,
          }}>
            <div>当前用户</div>
            <div style={{ marginTop: 4, color: '#fff', fontSize: 13, fontWeight: 500 }}>
              {user.username || ''}
              {user.role && (
                <Tag color="blue" style={{ marginLeft: 6, transform: 'scale(0.85)', transformOrigin: 'left' }}>
                  {user.role}
                </Tag>
              )}
            </div>
          </div>
        )}
      </Sider>
      <Layout style={{ background: '#f8f9fb', minWidth: 0 }}>
        <Header
          style={{
            background: '#fff',
            padding: '0 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid #e6e8ec',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              onClick={() => setCollapsed((v) => !v)}
              style={{
                cursor: 'pointer', color: '#5b6171', fontSize: 16,
                width: 32, height: 32, borderRadius: 8,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#f4f5f7')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              {collapsed ? '☰' : '✕'}
            </span>
            <span style={{ color: '#5b6171', fontSize: 13 }}>
              {items.find((i) => i.key === location.pathname)?.label || ''}
            </span>
          </div>
          <Dropdown
            menu={{
              items: [
                { key: 'pwd', icon: <KeyOutlined />, label: '修改密码', onClick: () => setPwdOpen(true) },
                { type: 'divider' },
                { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout },
              ],
            }}
            placement="bottomRight"
          >
            <span style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Avatar
                size={28}
                icon={<UserOutlined />}
                style={{ background: 'linear-gradient(135deg,#3a5cff,#8b5cf6)' }}
              />
              <span style={{ fontWeight: 500 }}>{user.username || ''}</span>
            </span>
          </Dropdown>
        </Header>
        <Content
          className="dl-fadein"
          style={{ overflow: 'auto', height: 'calc(100vh - 56px)', minWidth: 0 }}
        >
          <Outlet />
        </Content>
      </Layout>

      <Modal
        title="修改密码"
        open={pwdOpen}
        onCancel={() => { pwdForm.resetFields(); setPwdOpen(false) }}
        onOk={changePwd}
        width={420}
        okText="确认修改"
      >
        <p style={{ color: '#5b6171', fontSize: 13, marginTop: 4, marginBottom: 16 }}>
          修改后下次登录请使用新密码。
        </p>
        <Form form={pwdForm} layout="vertical">
          <Form.Item name="oldPassword" label="原密码" rules={[{ required: true, message: '请输入原密码' }]}>
            <Input.Password autoFocus placeholder="原密码" />
          </Form.Item>
          <Form.Item name="newPassword" label="新密码" rules={[
            { required: true, message: '请输入新密码' },
            { min: 8, message: '至少 8 位' },
          ]}>
            <Input.Password placeholder="至少 8 位" />
          </Form.Item>
          <Form.Item name="confirmPassword" label="再次输入新密码" rules={[{ required: true, message: '请再次输入新密码' }]}>
            <Input.Password placeholder="再次输入新密码" />
          </Form.Item>
        </Form>
      </Modal>
    </Layout>
  )
}
