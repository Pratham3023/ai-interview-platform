/**
 * Auth Context - provides user state globally
 */

import React, { createContext, useContext, useState, useEffect } from 'react'
import { authAPI } from '../services/api'

const AuthContext = createContext(null)

/** Where a signed-in person lands: admins on the admin console, everyone else on their dashboard. */
export const homeFor = (user) => (user?.role === 'admin' ? '/admin' : '/dashboard')

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('user')
      return stored ? JSON.parse(stored) : null
    } catch { return null }
  })
  const [loading, setLoading] = useState(false)

  const login = async (email, password) => {
    setLoading(true)
    try {
      const data = await authAPI.login(email, password)
      localStorage.setItem('access_token', data.access_token)
      const userData = { id: data.user_id, full_name: data.full_name, email: data.email, role: data.role || 'user' }
      localStorage.setItem('user', JSON.stringify(userData))
      setUser(userData)
      return data
    } finally {
      setLoading(false)
    }
  }

  const register = async (email, password, fullName) => {
    setLoading(true)
    try {
      const data = await authAPI.register({ email, password, full_name: fullName })
      localStorage.setItem('access_token', data.access_token)
      const userData = { id: data.user_id, full_name: data.full_name, email: data.email, role: data.role || 'user' }
      localStorage.setItem('user', JSON.stringify(userData))
      setUser(userData)
      return data
    } finally {
      setLoading(false)
    }
  }

  // Refresh the stored profile once per load so a role change (or suspension) is picked up.
  useEffect(() => {
    if (!localStorage.getItem('access_token')) return
    authAPI.getMe().then(me => {
      setUser(prev => {
        if (!prev) return prev
        const next = { ...prev, full_name: me.full_name, email: me.email, role: me.role || 'user' }
        localStorage.setItem('user', JSON.stringify(next))
        return next
      })
    }).catch(() => {})
  }, [])

  const logout = () => {
    localStorage.removeItem('access_token')
    localStorage.removeItem('user')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
