import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { api, setToken } from '../utils/api'

const AuthContext = createContext(null)

// Remember who was signed in, so the app opens straight away and confirms the
// account in the background. This only decides what to draw: the server checks
// the token on every request.
const USER_KEY = 'bodymax_user'

function readSavedUser() {
  try {
    const token = localStorage.getItem('bodymax_token')
    const saved = JSON.parse(localStorage.getItem(USER_KEY) || 'null')
    return token && saved?.token === token ? saved.user : null
  } catch {
    return null
  }
}

function saveUser(user) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify({ token: localStorage.getItem('bodymax_token'), user }))
    else localStorage.removeItem(USER_KEY)
  } catch {
    // Storage unavailable: the app just checks the account before drawing.
  }
}

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(readSavedUser)
  const [loading, setLoading] = useState(!user)

  const setUser = useCallback((next) => {
    saveUser(next)
    setUserState(next)
  }, [])

  const loadMe = useCallback(async () => {
    const token = localStorage.getItem('bodymax_token')
    if (!token) {
      setLoading(false)
      return
    }
    try {
      const data = await api('/auth/me')
      setUser(data.user)
    } catch (err) {
      // Only sign out when the server rejects the account, not on a bad signal.
      if (err.status === 401 && localStorage.getItem('bodymax_token') === token) {
        setToken(null)
        setUser(null)
      }
    } finally {
      setLoading(false)
    }
  }, [setUser])

  useEffect(() => {
    loadMe()
  }, [loadMe])

  const login = async (email, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } })
    setToken(data.token)
    setUser(data.user)
    return data.user
  }

  const logout = () => {
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, loadMe }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
