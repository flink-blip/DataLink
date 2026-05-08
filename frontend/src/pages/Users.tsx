import { useEffect, useState } from 'react'
import {
  Button, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag, Tooltip, App as AntdApp,
} from 'antd'
import {
  PlusOutlined, ReloadOutlined, EditOutlined, DeleteOutlined, KeyOutlined, UserOutlined,
} from '@ant-design/icons'
import { api, type UserView } from '../api'
import PageHeader from '../components/PageHeader'

const ROLE_OPTIONS = [
  { value: 'ADMIN',   label: 'ADMIN  · 超级管理员' },
  { value: 'DBA',     label: 'DBA    · 数据库管理员' },
  { value: 'DEV',     label: 'DEV    · 开发人员' },
  { value: 'ANALYST', label: 'ANALYST· 数据分析师' },
  { value: 'OPS',     label: 'OPS    · 运维人员' },
  { value: 'AUDITOR', label: 'AUDITOR· 审计员' },
]

const ROLE_COLOR: Record<string, string> = {
  ADMIN: 'red', DBA: 'orange', DEV: 'blue',
  ANALYST: 'green', OPS: 'purple', AUDITOR: 'gold',
}

export default function Users() {
  const { message } = AntdApp.useApp()
  const [data, setData] = useState<UserView[]>([])
  const [loading, setLoading] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState<UserView | null>(null)
  const [pwdOpen, setPwdOpen] = useState<UserView | null>(null)

  const [createForm] = Form.useForm()
  const [editForm] = Form.useForm()
  const [pwdForm] = Form.useForm()

  const me = JSON.parse(localStorage.getItem('datalink-user') || '{}')

  async function load() {
    setLoading(true)
    try { setData(await api.listUsers()) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  function openCreate() {
    createForm.resetFields()
    createForm.setFieldsValue({ role: 'DEV' })
    setCreateOpen(true)
  }

  async function submitCreate() {
    const v = await createForm.validateFields()
    await api.createUser(v)
    message.success(`已创建用户 ${v.username}`)
    setCreateOpen(false)
    load()
  }

  function openEdit(u: UserView) {
    editForm.resetFields()
    editForm.setFieldsValue({
      role: u.role,
      email: u.email,
      status: u.status === 'ACTIVE',
    })
    setEditOpen(u)
  }

  async function submitEdit() {
    if (!editOpen) return
    const v = await editForm.validateFields()
    await api.updateUser(editOpen.id, {
      role: v.role,
      email: v.email,
      status: v.status ? 'ACTIVE' : 'DISABLED',
    })
    message.success('已更新')
    setEditOpen(null)
    load()
  }

  function openPwd(u: UserView) {
    pwdForm.resetFields()
    setPwdOpen(u)
  }

  async function submitPwd() {
    if (!pwdOpen) return
    const v = await pwdForm.validateFields()
    await api.resetUserPassword(pwdOpen.id, v.newPassword)
    message.success(`已重置 ${pwdOpen.username} 的密码`)
    setPwdOpen(null)
  }

  async function onDelete(u: UserView) {
    await api.deleteUser(u.id)
    message.success(`已删除用户 ${u.username}`)
    load()
  }

  async function toggleStatus(u: UserView) {
    const next = u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'
    await api.updateUser(u.id, { status: next })
    message.success(next === 'ACTIVE' ? `已启用 ${u.username}` : `已禁用 ${u.username}`)
    load()
  }

  return (
    <div className="dl-page">
      <PageHeader
        title="用户管理"
        subtitle={`平台共 ${data.length} 个用户 · 仅 ADMIN 角色可访问`}
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建用户</Button>
          </Space>
        }
      />

      <div className="dl-card" style={{ padding: '0 8px 12px' }}>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={data}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: 'ID', dataIndex: 'id', width: 60 },
            { title: '用户名', dataIndex: 'username', render: (v, r) => (
                <Space>
                  <UserOutlined style={{ color: '#5d83ff' }} />
                  <b>{v}</b>
                  {r.username === me.username && <Tag color="blue">我</Tag>}
                </Space>
              ),
            },
            { title: '角色', dataIndex: 'role', width: 110, render: (v) =>
                <Tag color={ROLE_COLOR[v] || 'default'}>{v}</Tag> },
            { title: '邮箱', dataIndex: 'email', width: 180, render: (v) => v || '-' },
            { title: '状态', dataIndex: 'status', width: 110, render: (v, r) => (
                <Switch
                  checked={v === 'ACTIVE'}
                  checkedChildren="启用"
                  unCheckedChildren="禁用"
                  disabled={r.username === me.username}
                  onChange={() => toggleStatus(r)}
                />
              ),
            },
            { title: '最近登录', dataIndex: 'lastLoginAt', width: 170, render: (v) =>
                <span style={{ fontSize: 12, color: '#5b6171' }}>
                  {v ? v.replace('T', ' ').slice(0, 19) : '从未登录'}
                </span> },
            { title: '创建时间', dataIndex: 'createdAt', width: 170, render: (v) =>
                <span style={{ fontSize: 12, color: '#5b6171' }}>
                  {v ? v.replace('T', ' ').slice(0, 19) : '-'}
                </span> },
            {
              title: '操作', width: 200, render: (_, r) => (
                <Space>
                  <Tooltip title="编辑角色 / 邮箱"><Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} /></Tooltip>
                  <Tooltip title="重置密码"><Button size="small" icon={<KeyOutlined />} onClick={() => openPwd(r)} /></Tooltip>
                  <Popconfirm
                    title={`确认删除 ${r.username}？此操作不可恢复`}
                    disabled={r.username === me.username}
                    onConfirm={() => onDelete(r)}
                  >
                    <Tooltip title={r.username === me.username ? '不能删除自己' : '删除'}>
                      <Button size="small" danger icon={<DeleteOutlined />} disabled={r.username === me.username} />
                    </Tooltip>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </div>

      {/* 新建用户 */}
      <Modal
        title="新建用户"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={submitCreate}
        width={520}
        okText="创建"
      >
        <Form form={createForm} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="username" label="用户名" rules={[
            { required: true, message: '请输入用户名' },
            { min: 3, max: 32, message: '3-32 个字符' },
          ]}>
            <Input placeholder="如：alice" />
          </Form.Item>
          <Form.Item name="password" label="初始密码" rules={[
            { required: true, message: '请输入初始密码' },
            { min: 8, message: '至少 8 位' },
          ]}>
            <Input.Password placeholder="至少 8 位" />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true }]}>
            <Select options={ROLE_OPTIONS} />
          </Form.Item>
          <Form.Item name="email" label="邮箱" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 编辑用户 */}
      <Modal
        title={editOpen ? `编辑用户：${editOpen.username}` : '编辑用户'}
        open={!!editOpen}
        onCancel={() => setEditOpen(null)}
        onOk={submitEdit}
        width={520}
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="role" label="角色" rules={[{ required: true }]}>
            <Select options={ROLE_OPTIONS} />
          </Form.Item>
          <Form.Item name="email" label="邮箱" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="status" label="启用状态" valuePropName="checked"
                     extra={editOpen?.username === me.username ? '不能修改自己的启用状态' : ''}>
            <Switch checkedChildren="启用" unCheckedChildren="禁用"
                    disabled={editOpen?.username === me.username} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 重置密码 */}
      <Modal
        title={pwdOpen ? `重置密码：${pwdOpen.username}` : '重置密码'}
        open={!!pwdOpen}
        onCancel={() => setPwdOpen(null)}
        onOk={submitPwd}
        width={460}
        okText="重置"
        okButtonProps={{ danger: true }}
      >
        <p style={{ color: '#5b6171', fontSize: 13, marginTop: 4, marginBottom: 16 }}>
          重置后该用户使用新密码登录。请通过安全渠道把新密码告知本人。
        </p>
        <Form form={pwdForm} layout="vertical">
          <Form.Item name="newPassword" label="新密码" rules={[
            { required: true, message: '请输入新密码' },
            { min: 8, message: '至少 8 位' },
          ]}>
            <Input.Password placeholder="至少 8 位" autoFocus />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
