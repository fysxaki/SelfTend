import { LockOutlined } from '@ant-design/icons'
import { Button, Input, message } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { login } from '@/api'

export default function Login() {
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleLogin = async () => {
    if (!code.trim()) return
    setLoading(true)
    try {
      await login(code.trim())
      localStorage.setItem('selftend_code', code.trim())
      navigate('/', { replace: true })
    } catch (e) {
      // 503 = 服务器没配 ACCESS_CODE，提示要比「访问码错误」具体，否则会以为是自己输错了
      const resp = (e as { response?: { status?: number; data?: { error?: string } } }).response
      // 只有 401 才是访问码错；后端没启动（vite 代理回 502/504）或断网时别误报成「访问码错误」
      if (resp?.status === 503 && resp.data?.error) message.error({ content: resp.data.error, duration: 8 })
      else if (resp?.status === 401) message.error('访问码错误')
      else message.error({ content: `连不上后端${resp?.status ? `（HTTP ${resp.status}）` : ''}，请确认后端已启动、网络正常`, duration: 6 })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        minHeight: '100svh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f4f9f7',
      }}
    >
      <div
        style={{
          width: 340,
          background: '#fff',
          borderRadius: 20,
          padding: '40px 32px',
          boxShadow: '0 4px 24px rgba(74,138,131,0.10)',
          border: '1.5px solid #c8dcd6',
          textAlign: 'center',
        }}
      >
        {/* Logo */}
        <div style={{ fontSize: 36, marginBottom: 8, color: '#4a8a83' }}>◈</div>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#1e1826', marginBottom: 4 }}>
          SelfTend
        </div>
        <div style={{ fontSize: 13, color: '#9ca3af', marginBottom: 32 }}>
          输入访问码进入
        </div>

        {/* 输入框 */}
        <Input
          prefix={<LockOutlined style={{ color: '#b8d8d3' }} />}
          placeholder="访问码"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onPressEnter={handleLogin}
          size="large"
          type="password"
          style={{ marginBottom: 16, borderRadius: 10 }}
        />

        <Button
          type="primary"
          size="large"
          block
          loading={loading}
          onClick={handleLogin}
          style={{ borderRadius: 10 }}
        >
          进入
        </Button>
      </div>
    </div>
  )
}
