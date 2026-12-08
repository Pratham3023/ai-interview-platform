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
 * Framed dashboard canvas. Two shells on one frame:
 *  - user:  the reel's pill icon rail (bottom bar on phones) and a greeting header;
 *  - admin: a labelled console sidebar in groups, a live status strip and denser cards.
 * The active marker slides between items, and each section's cards rise in turn.
 */
export default function Shell({ variant = 'user', nav, active, onNav, title, subtitle, search, tools, home = '/', viewKey, status, children }) {
  const { user, logout } = useAuth()
  const { reduced, toggle, pref } = useMotionPref()
  const navigate = useNavigate()
  const signOut = () => { logout(); navigate('/') }
  const admin = variant === 'admin'
  const systemOff = reduced && pref === 'system'

  return (
    <div className={'dsh' + (admin ? ' dsh-admin' : ' dsh-user')}>
      <div className="dsh-frame">
        {admin ? (
          <aside className="dsh-side" aria-label="Sections">
            <button type="button" className="dsh-brand" onClick={() => navigate(home)} aria-label="Back to the home page">
              <Mark size={24} /><span><b>InterviewAI</b><small>Admin console</small></span>
            </button>
            <nav>
              {groupNav(nav).map(([group, items]) => (
                <div key={group} className="dsh-group">
                  <div className="dsh-group-h">{group}</div>
                  {items.map(n => {
                    const Icon = n.icon
                    const on = active === n.id
                    return (
                      <button key={n.id} type="button" className={'dsh-item' + (on ? ' is-on' : '')}
                        aria-current={on ? 'page' : undefined} onClick={() => onNav(n.id)} data-tip={n.label}>
                        {on && <motion.span layoutId="dsh-admin-on" className="dsh-item-bg" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                        <Icon size={17} strokeWidth={1.8} /><span className="dsh-item-l">{n.label}</span>
                        {n.badge ? <span className="dsh-count">{n.badge}</span> : null}
                      </button>
                    )
                  })}
                </div>
              ))}
            </nav>
            <div className="dsh-side-foot">
              <button type="button" className="dsh-item" onClick={toggle} data-tip={reduced ? 'Turn motion on' : 'Reduce motion'}>
                {reduced ? <ZapOff size={16} strokeWidth={1.8} /> : <Zap size={16} strokeWidth={1.8} />}<span className="dsh-item-l">{reduced ? 'Motion off' : 'Motion on'}</span>
              </button>
              <button type="button" className="dsh-item" onClick={signOut} data-tip="Sign out">
                <LogOut size={16} strokeWidth={1.8} /><span className="dsh-item-l">Sign out</span>
              </button>
              <div className="dsh-me">
                <span className="dsh-avatar sm" aria-hidden="true">{initials(user?.full_name)}</span>
                <span className="dsh-item-l"><b>{user?.full_name}</b><small>{user?.email}</small></span>
              </div>
            </div>
          </aside>
        ) : (
          <aside className="dsh-rail" aria-label="Sections">
            <button type="button" className="dsh-logo" onClick={() => navigate(home)} aria-label="Back to the home page" style={{ background: 'none', border: 0, cursor: 'pointer' }}>
              <Mark />
            </button>
            <nav className="dsh-pill">
              {nav.map(n => {
                const Icon = n.icon
                const on = active === n.id
                return (
                  <button key={n.id} type="button" className={'dsh-ico' + (on ? ' is-on' : '')}
                    data-tip={n.label} aria-label={n.label} aria-current={on ? 'page' : undefined}
                    onClick={() => onNav(n.id)}>
                    {on && <motion.span layoutId="dsh-user-on" className="dsh-ico-bg" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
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
        )}

        <main className="dsh-main">
          {admin && status}
          <header className="dsh-head">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div key={viewKey + title} className="dsh-title"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, clipPath: 'inset(0 0 100% 0)' }}
                animate={{ opacity: 1, y: 0, clipPath: 'inset(0 0 0% 0)', transition: { duration: 0.42, ease: EASE } }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                <h1>{title}</h1>
                {subtitle && <p>{subtitle}</p>}
              </motion.div>
            </AnimatePresence>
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
          {systemOff && (
            <div className="dsh-hint" role="note">
              <ZapOff size={14} /> Animations are off because your computer is set to reduce motion.
              <button type="button" className="dsh-link" onClick={toggle}>Turn them on here</button>
            </div>
          )}
          <View k={viewKey}>{children}</View>
        </main>
      </div>
    </div>
  )
}

const groupNav = (nav) => {
  const out = []
  for (const n of nav) {
    const g = n.group || 'Sections'
    const last = out[out.length - 1]
    if (last && last[0] === g) last[1].push(n); else out.push([g, [n]])
  }
  return out
}

/**
 * Section swap. The old view fades out fast; the new one arrives and its cards
 * rise in sequence (40ms apart, capped so the last starts by 360ms). Each card
 * passes its start time to the charts inside it as --d, so bars grow and lines
 * draw as their card lands, not behind it.
 */
export function View({ k, children }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={k} className="dview-wrap"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: reduce ? 0.16 : 0.12, ease: EASE } }}
        exit={{ opacity: 0, transition: { duration: 0.1, ease: EASE } }}>
        <Stagger reduce={reduce}>{children}</Stagger>
      </motion.div>
    </AnimatePresence>
  )
}

function Stagger({ reduce, children }) {
  const ref = React.useRef(null)
  // runs after every render, so cards that arrive later (after data loads) get their start time too
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.querySelectorAll('.dsh-card, .dsk').forEach((c, i) => {
      if (!c.style.getPropertyValue('--d')) c.style.setProperty('--d', `${Math.min(i * 45, 360)}ms`)
    })
  })
  return <div ref={ref} className={'dview enter' + (reduce ? ' calm' : '')}>{children}</div>
}

/** A number that counts up to its value once, then follows changes. */
export function Num({ value, decimals = 0, duration = 700 }) {
  const reduce = useReducedMotion()
  const [shown, setShown] = React.useState(reduce ? value : 0)
  const from = React.useRef(0)
  React.useEffect(() => {
    if (typeof value !== 'number' || Number.isNaN(value)) return
    if (reduce) { setShown(value); from.current = value; return }
    let raf, t0
    const a = from.current
    const tick = (t) => {
      if (!t0) t0 = t
      const k = Math.min(1, (t - t0) / duration)
      const v = a + (value - a) * (1 - Math.pow(1 - k, 4))
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, reduce, duration])
  if (typeof value !== 'number' || Number.isNaN(value)) return value ?? '–'
  return <>{shown.toFixed(decimals)}</>
}

/** Pointer-following sheen on cards (fine pointers only; CSS does the drawing). */
const glow = (e) => {
  if (e.pointerType !== 'mouse') return
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}

/** Card wrapper with a heading row. */
export function Card({ title, sub, action, className = '', children, ...rest }) {
  return (
    <section className={'dsh-card ' + className} onPointerMove={glow} {...rest}>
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
    <Tag className="dsh-card kpi" onClick={onClick} onPointerMove={glow} type={onClick ? 'button' : undefined}
      style={onClick ? { textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit', width: '100%' } : undefined}>
      <div className="kpi-top">
        <span className="kpi-ic">{Icon && <Icon size={18} strokeWidth={1.7} />}</span>
        <span className="kpi-label">{label}</span>
      </div>
      <div className="kpi-row">
        <span className="kpi-val">{typeof value === 'number' ? <Num value={value} decimals={Number.isInteger(value) ? 0 : 1} /> : value}{unit && <small>{unit}</small>}</span>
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
