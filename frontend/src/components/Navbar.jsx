import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { LogOut, Search, LayoutDashboard, PlusCircle, ShieldCheck } from 'lucide-react'
import { useAuth, homeFor } from '../context/AuthContext'
import { Wordmark } from './Marks'
import { MotionToggle } from './Motion'

export default function Navbar({ onOpenCommand }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  const handleLogout = () => { logout(); navigate('/') }
  const isActive = (path) => location.pathname.startsWith(path)

  const navLinks = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/upload',    label: 'New interview', icon: PlusCircle },
    ...(user?.role === 'admin' ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck }] : []),
  ]

  return (
    <nav className={'navbar' + (scrolled ? ' is-scrolled' : '')} aria-label="Main">
      <div className="navbar-inner">
        <Wordmark to={homeFor(user)} />

        <div className="navbar-links">
          {navLinks.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={'navbar-link' + (isActive(to) ? ' active' : '')}
              aria-current={isActive(to) ? 'page' : undefined}
            >
              {isActive(to) && (
                <motion.span layoutId="nav-pill" className="navbar-link-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
              )}
              <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>

        <div className="navbar-right">
          <button onClick={onOpenCommand} className="navbar-cmd-btn" aria-label="Jump to a page">
            <Search size={16} strokeWidth={1.75} />
            <span className="navbar-cmd-text">Jump to…</span>
            <kbd>Ctrl K</kbd>
          </button>

          <MotionToggle />

          <div className="navbar-user">
            <div className="navbar-avatar" aria-hidden="true">
              {user?.full_name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <span className="navbar-username">{user?.full_name?.split(' ')[0]}</span>
            <button onClick={handleLogout} title="Sign out" aria-label="Sign out" className="icon-btn">
              <LogOut size={18} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    </nav>
  )
}
