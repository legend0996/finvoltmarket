const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export function getToken() { return localStorage.getItem('finvolt_token') }

export async function api(path, options = {}) {
  const token = getToken()
  const headers = new Headers(options.headers || {})
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (!(options.body instanceof FormData) && options.body) headers.set('Content-Type', 'application/json')

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    const networkError = new Error(
      offline
        ? 'You appear to be offline. Reconnect and try again.'
        : 'The Finvolt server is unavailable. Check that the backend is running, then try again.',
    )
    networkError.code = 'NETWORK_ERROR'
    throw networkError
  }
  const text = await response.text()
  let data = {}
  try { data = text ? JSON.parse(text) : {} } catch { data = { error: text || 'Unexpected server response' } }

  if (response.status === 401) {
    localStorage.removeItem('finvolt_token')
    localStorage.removeItem('finvolt_user')
  }
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed')
    error.status = response.status
    error.fields = data.fields
    error.data = data
    throw error
  }
  return data
}

export const API_PATHS = {
  register: '/api/auth/register',
  login: '/api/auth/login',
  profile: '/api/client/profile',
  whatsappStatus: '/api/client/whatsapp/status',
  whatsappConnect: '/api/client/whatsapp/connect',
  pairingCode: '/api/client/whatsapp/pairing-code',
  whatsappDisconnect: '/api/client/whatsapp/disconnect',
  groups: '/api/client/whatsapp/groups',
  campaigns: '/api/client/campaigns',
  adminStats: '/api/admin/stats',
  adminUsers: '/api/admin/users',
  adminCampaigns: '/api/admin/campaigns',
}
