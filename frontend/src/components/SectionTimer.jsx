import React, { useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'

/**
 * Countdown for one exam section.
 *
 * The deadline is saved in localStorage per session + section, so a page refresh
 * keeps the remaining time instead of restarting the clock.
 * `onExpire` is called once when the time reaches zero.
 */
export function useSectionTimer(sessionId, section, limitSeconds, onExpire) {
  const [remaining, setRemaining] = useState(limitSeconds || 0)
  const expireRef = useRef(onExpire)
  const firedRef = useRef(false)
  expireRef.current = onExpire

  useEffect(() => {
    firedRef.current = false
    if (!sessionId || !section || !limitSeconds) {
      setRemaining(0)
      return undefined
    }
    const key = `section-deadline:${sessionId}:${section}`
    let deadline = Number(localStorage.getItem(key))
    if (!deadline) {
      deadline = Date.now() + limitSeconds * 1000
      localStorage.setItem(key, String(deadline))
    }

    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0 && !firedRef.current) {
        firedRef.current = true
        expireRef.current?.()
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [sessionId, section, limitSeconds])

  return remaining
}

export function clearSectionTimers(sessionId) {
  Object.keys(localStorage)
    .filter(k => k.startsWith(`section-deadline:${sessionId}:`))
    .forEach(k => localStorage.removeItem(k))
}

function formatTime(total) {
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(h ? 2 : 1, '0')
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export default function SectionTimer({ remaining, limitSeconds, label }) {
  if (!limitSeconds) return null
  const low = remaining <= 60
  const warn = remaining <= Math.min(300, limitSeconds * 0.2)
  const color = low ? 'var(--danger)' : warn ? 'var(--warning)' : 'var(--text)'
  const minutes = Math.round(limitSeconds / 60)

  return (
    <span
      className="tabular"
      role="timer"
      aria-label={`${label} time left: ${formatTime(remaining)}`}
      title={`${label}: ${minutes} min for this section`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        fontWeight: 650, fontSize: '0.95rem', color, whiteSpace: 'nowrap',
        padding: '4px 10px', border: '1px solid var(--rule)', borderRadius: 6,
      }}
    >
      <Clock size={15} aria-hidden="true" />
      {formatTime(remaining)}
      {/* Announce only the final minute to screen readers */}
      {low && <span className="visually-hidden" aria-live="assertive">{remaining === 60 ? 'One minute left' : ''}</span>}
    </span>
  )
}
