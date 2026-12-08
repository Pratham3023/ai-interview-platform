import React from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { LogOut, Search, Zap, ZapOff, ArrowUpRight, ArrowDownRight, Minus, Inbox } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useMotionPref, useReducedMotion } from '../context/MotionPref'
import './dash.css'

const EASE = [0.23, 1, 0.32, 1]

/** The landing page's chronograph, reduced to a mark. */
export function Mark({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i / 12) * Math.PI * 2
        return <line key={i} x1={16 + 10 * Math.cos(a)} y1={16 + 10 * Math.sin(a)} x2={16 + 12 * Math.cos(a)} y2={16 + 12 * Math.sin(a)} stroke="currentColor" strokeWidth={i % 3 ? 1 : 1.8} />
      })}
      <line x1="16" y1="16" x2="16" y2="8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <line x1="16" y1="16" x2="21.5" y2="18.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="14.2" y="0.5" width="3.6" height="3" rx="1" fill="currentColor" />
    </svg>
  )
}

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?'

/**
 * Framed dashboard canvas: pill icon rail on the left (bottom bar on phones),
 * greeting header with search and round icon buttons, and a crossfading body.
 */
export default function Shell({ nav, active, onNav, title, subtitle, search, tools, home = '/', viewKey, children }) {
  const { user, logout } = useAuth()
  const { reduced, toggle } = useMotionPref()
  const navigate = useNavigate()
  const signOut = () => { logout(); navigate('/') }

  return (
    <div className="dsh">
      <div className="dsh-frame">
        <aside className="dsh-rail" aria-label="Sections">
          <button type="button" className="dsh-logo" onClick={() => navigate(home)} aria-label="Back to the home page" style={{ background: 'none', border: 0, cursor: 'pointer' }}>
            <Mark />
          </button>
          <nav className="dsh-pill">
            {nav.map(n => {
              const Icon = n.icon
              return (
                <button key={n.id} type="button" className={'dsh-ico' + (active === n.id ? ' is-on' : '')}
                  data-tip={n.label} aria-label={n.label} aria-current={active === n.id ? 'page' : undefined}
                  onClick={() => onNav(n.id)}>
                  <Icon size={18} strokeWidth={1.8} />
                  {n.badge ? <span className="dsh-badge">{n.badge}</span> : null}
                </button>
              )
            })}
          </nav>
          <div className="dsh-pill">
            <button type="button" className="dsh-ico" onClick={toggle}
              data-tip={reduced ? 'Turn motion on' : 'Reduce motion'} aria-label={reduced ? 'Turn motion on' : 'Reduce motion'}>
              {reduced ? <ZapOff size={17} strokeWidth={1.8} /> : <Zap size={17} strokeWidth={1.8} />}
            </button>
            <button type="button" className="dsh-ico" onClick={signOut} data-tip="Sign out" aria-label="Sign out">
              <LogOut size={17} strokeWidth={1.8} />
            </button>
          </div>
          <div className="dsh-avatar" title={user?.full_name} aria-hidden="true">{initials(user?.full_name)}</div>
        </aside>

        <main className="dsh-main">
          <header className="dsh-head">
            <div>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <div className="dsh-tools">
              {search && (
                <label className="dsh-search">
                  <span className="visually-hidden">{search.label || 'Search'}</span>
                  <input value={search.value} onChange={e => search.onChange(e.target.value)} placeholder={search.placeholder || 'Search…'}
                    onKeyDown={e => { if (e.key === 'Enter') search.onSubmit?.(search.value) }} />
                  <button type="button" className="dsh-go" aria-label="Search" onClick={() => search.onSubmit?.(search.value)}><Search size={15} /></button>
                </label>
              )}
              {tools}
            </div>
          </header>
          <View k={viewKey}>{children}</View>
        </main>
      </div>
    </div>
  )
}

/** Crossfade between sections: old view leaves faster than the new one arrives. */
export function View({ k, children }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={k} className="dview"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: reduce ? 0.12 : 0.24, ease: EASE } }}
        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE } }}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/** Card wrapper with a heading row. */
export function Card({ title, sub, action, className = '', children, ...rest }) {
  return (
    <section className={'dsh-card ' + className} {...rest}>
      {(title || action) && (
        <div className="dsh-card-h">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

/** Delta chip: green up, coral down, grey flat. `invert` when lower is better. */
export function Delta({ value, suffix = '', invert = false, digits = 1 }) {
  if (value == null || Number.isNaN(value)) return <span className="chip">new</span>
  const v = Math.round(value * 10 ** digits) / 10 ** digits
  const good = invert ? v < 0 : v > 0
  const cls = v === 0 ? '' : good ? 'up' : 'down'
  const Icon = v === 0 ? Minus : v > 0 ? ArrowUpRight : ArrowDownRight
  return <span className={'chip ' + cls}><Icon size={12} strokeWidth={2.4} />{Math.abs(v)}{suffix}</span>
}

/** A KPI card: icon, label, value, delta chip and a note. */
export function Kpi({ icon: Icon, label, value, unit, delta, deltaSuffix, note, invert, onClick }) {
  const digits = deltaSuffix === '%' ? 0 : 1
  const Tag = onClick ? 'button' : 'section'
  return (
    <Tag className="dsh-card" onClick={onClick} type={onClick ? 'button' : undefined}
      style={onClick ? { textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit', width: '100%' } : undefined}>
      <div className="kpi-top">
        <span className="kpi-ic">{Icon && <Icon size={18} strokeWidth={1.7} />}</span>
        <span className="kpi-label">{label}</span>
      </div>
      <div className="kpi-row">
        <span className="kpi-val">{value}{unit && <small>{unit}</small>}</span>
        {delta !== undefined && <Delta value={delta} suffix={deltaSuffix} invert={invert} digits={digits} />}
        {note && <span className="kpi-note">{note}</span>}
      </div>
    </Tag>
  )
}

export function Empty({ icon: Icon = Inbox, title, children, action }) {
  return (
    <div className="dempty">
      <Icon size={26} strokeWidth={1.5} />
      {title && <b>{title}</b>}
      {children && <div style={{ maxWidth: 360 }}>{children}</div>}
      {action}
    </div>
  )
}

export function Skeleton({ rows = [96, 280, 220] }) {
  return (
    <div aria-busy="true" aria-label="Loading" style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        {[0, 1, 2, 3].map(i => <div key={i} className="dsk c-3" style={{ height: rows[0] }} />)}
      </div>
      <div className="dsh-grid">
        <div className="dsk c-8" style={{ height: rows[1] }} />
        <div className="dsk c-4" style={{ height: rows[1] }} />
      </div>
      <div className="dsk" style={{ height: rows[2] }} />
    </div>
  )
}

/** Side drawer with focus handling and Escape to close. */
export function Drawer({ open, onClose, label, children }) {
  const reduce = useReducedMotion()
  const ref = React.useRef(null)
  React.useEffect(() => {
    if (!open) return
    const prev = document.activeElement
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const t = setTimeout(() => ref.current?.querySelector('button, input, select, textarea')?.focus(), 30)
    const html = document.documentElement
    const prevOverflow = html.style.overflow
    html.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); html.style.overflow = prevOverflow; prev?.focus?.() }
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="dscrim" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.2 } }} exit={{ opacity: 0, transition: { duration: 0.14 } }} />
          <motion.aside ref={ref} className="ddrawer" role="dialog" aria-modal="true" aria-label={label}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0, transition: { duration: reduce ? 0.12 : 0.26, ease: EASE } }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 30, transition: { duration: 0.16, ease: EASE } }}>
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}

/** Download rows as CSV. */
export function downloadCSV(filename, rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = columns.map(c => esc(c.label)).join(',')
  const body = rows.map(r => columns.map(c => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(',')).join('\n')
  const blob = new Blob([head + '\n' + body], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const fmtDate = (d, opts = { day: 'numeric', month: 'short' }) => (d ? new Date(d).toLocaleDateString(undefined, opts) : '–')
export const fmtAgo = (d) => {
  if (!d) return 'never'
  const s = (Date.now() - new Date(d).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`
  return fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric' })
}
export const pct = (v) => (v == null ? '–' : `${Math.round(v)}`)
