import { useState } from 'react'
import { Button, Form, Input } from 'antd'
import { LockOutlined, UserOutlined, ThunderboltFilled } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'

export default function Login() {
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  async function onFinish(values: { username: string; password: string }) {
    setLoading(true)
    try {
      const res = await api.login(values.username, values.password)
      localStorage.setItem('datalink-token', res.token)
      localStorage.setItem('datalink-user', JSON.stringify({ username: res.username, role: res.role }))
      navigate('/dashboard')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: `
          radial-gradient(60% 50% at 80% 0%, rgba(93,131,255,0.35), transparent 60%),
          radial-gradient(60% 50% at 20% 100%, rgba(236,72,153,0.25), transparent 60%),
          linear-gradient(135deg, #0d0e10 0%, #1a1b1f 100%)
        `,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
        opacity: 0.5,
      }} />
      <div className="dl-glass" style={{
        width: 440,
        padding: '36px 36px 28px',
        borderRadius: 18,
        boxShadow: '0 24px 80px rgba(0,0,0,0.4), 0 1px 0 rgba(255,255,255,0.5) inset',
        border: '1px solid rgba(255,255,255,0.4)',
        position: 'relative',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: 'linear-gradient(135deg, #3a5cff 0%, #8b5cf6 60%, #ec4899 100%)',
            boxShadow: '0 6px 20px rgba(58,92,255,0.4)',
          }} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 600, color: '#0f1115', letterSpacing: -0.2 }}>DataLink</div>
            <div style={{ fontSize: 12, color: '#5b6171' }}>数据库管理平台</div>
          </div>
        </div>

        <h2 style={{ fontSize: 22, fontWeight: 600, marginTop: 24, marginBottom: 4, letterSpacing: -0.3 }}>
          欢迎回来 👋
        </h2>
        <p style={{ color: '#5b6171', fontSize: 13, marginBottom: 24 }}>
          请使用您的账号登录平台
        </p>

        <Form layout="vertical" onFinish={onFinish}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined style={{ color: '#8b91a0' }} />} placeholder="请输入用户名" autoFocus size="large" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined style={{ color: '#8b91a0' }} />} placeholder="请输入密码" size="large" />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            size="large"
            loading={loading}
            icon={<ThunderboltFilled />}
            style={{
              height: 44,
              fontWeight: 500,
              background: 'linear-gradient(135deg, #3a5cff 0%, #5d83ff 100%)',
              boxShadow: '0 8px 24px rgba(58,92,255,0.3)',
              border: 'none',
            }}
          >
            登 录
          </Button>
        </Form>
      </div>
    </div>
  )
}
