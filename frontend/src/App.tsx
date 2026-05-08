import { Navigate, Route, Routes } from 'react-router-dom'
import Login from './pages/Login'
import MainLayout from './pages/MainLayout'
import Dashboard from './pages/Dashboard'
import Datasources from './pages/Datasources'
import SqlEditor from './pages/SqlEditor'
import AuditLogs from './pages/AuditLogs'
import Users from './pages/Users'
import RedisConsole from './pages/RedisConsole'

function isAuthed() {
  return !!localStorage.getItem('datalink-token')
}

function Protected({ children }: { children: React.ReactNode }) {
  return isAuthed() ? <>{children}</> : <Navigate to="/login" replace />
}

function defaultLanding() {
  try {
    const u = JSON.parse(localStorage.getItem('datalink-user') || '{}')
    const role = (u.role || '').toUpperCase()
    // 普通用户进 Dashboard 会被 403；他们的工作页面是 SQL 编辑器
    if (role === 'ADMIN' || role === 'DBA' || role === 'AUDITOR') return '/dashboard'
    return '/sql'
  } catch { return '/sql' }
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <Protected>
            <MainLayout />
          </Protected>
        }
      >
        <Route index element={<Navigate to={defaultLanding()} replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="sql" element={<SqlEditor />} />
        <Route path="datasources" element={<Datasources />} />
        <Route path="audit" element={<AuditLogs />} />
        <Route path="users" element={<Users />} />
        <Route path="redis" element={<RedisConsole />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
