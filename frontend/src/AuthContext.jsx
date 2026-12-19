import { createContext, useContext, useMemo, useState } from 'react'
import { api } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('finvolt_token'))
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('finvolt_user')) } catch { return null }
  })

  const login = async (credentials) => {
    const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(credentials) })
    localStorage.setItem('finvolt_token', result.token)
    localStorage.setItem('finvolt_user', JSON.stringify(result.user))
    setToken(result.token)
    setUser(result.user)
    return result.user
  }

  const register = async (payload) => {
    const result = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) })
    localStorage.setItem('finvolt_token', result.token)
    localStorage.setItem('finvolt_user', JSON.stringify(result.user))
    setToken(result.token)
    setUser(result.user)
    return result.user
  }

  const logout = () => {
    localStorage.removeItem('finvolt_token')
    localStorage.removeItem('finvolt_user')
    setToken(null)
    setUser(null)
  }

  const value = useMemo(() => ({ token, user, login, register, logout }), [token, user])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() { return useContext(AuthContext) }
