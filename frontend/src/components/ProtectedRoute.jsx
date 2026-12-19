import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function ProtectedRoute({ children, admin = false }) {
  const { token, user } = useAuth()
  const location = useLocation()
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (admin && user?.role !== 'admin') return <Navigate to="/app" replace />
  if (!admin && user?.role === 'admin' && location.pathname.startsWith('/app')) return <Navigate to="/admin" replace />
  return children
}
