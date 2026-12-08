import React, { useEffect, useRef, useState } from 'react'
import { motion, animate, useInView, useMotionValue, useSpring } from 'framer-motion'
import { Zap, ZapOff } from 'lucide-react'
import { useReducedMotion, useMotionPref } from '../context/MotionPref'

/*
 * Small motion helpers shared by every page.
 * All of them turn themselves off with prefers-reduced-motion, and the
 * pointer-driven ones also stay still on touch screens.
 */

const finePointer = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches

/**
 * Tilts its child in 3D toward the pointer, with a soft glare that follows it.
 * `max` is the largest tilt in degrees. Purely visual: clicks pass straight through.
 */
export function Tilt({ as = 'div', max = 8, scale = 1.015, glare = true, className = '', style, children, ...rest }) {
  const reduce = useReducedMotion()
  const [enabled, setEnabled] = useState(false)
  useEffect(() => { setEnabled(!reduce && finePointer()) }, [reduce])

  const rx = useMotionValue(0)
  const ry = useMotionValue(0)
  const s = useMotionValue(1)
  const srx = useSpring(rx, { stiffness: 220, damping: 22, mass: 0.6 })
  const sry = useSpring(ry, { stiffness: 220, damping: 22, mass: 0.6 })
  const ss = useSpring(s, { stiffness: 260, damping: 24 })
  const Tag = motion[as]

  const onMove = (e) => {
    if (!enabled) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width
    const py = (e.clientY - r.top) / r.height
    ry.set((px - 0.5) * 2 * max)
    rx.set(-(py - 0.5) * 2 * max)
    s.set(scale)
    e.currentTarget.style.setProperty('--gx', `${px * 100}%`)
    e.currentTarget.style.setProperty('--gy', `${py * 100}%`)
  }
  const onLeave = () => { rx.set(0); ry.set(0); s.set(1) }

  return (
    <Tag
      className={`tilt ${enabled ? 'is-tilt' : ''} ${className}`}
      style={enabled ? { ...style, rotateX: srx, rotateY: sry, scale: ss, transformPerspective: 900 } : style}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      {...rest}
    >
      {children}
      {glare && enabled && <span className="tilt-glare" aria-hidden="true" />}
    </Tag>
  )
}

/** Counts up to `value` the first time it scrolls into view. */
export function CountUp({ value = 0, duration = 1.4, decimals = 0, suffix = '', className, style }) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, amount: 0.6 })
  const reduce = useReducedMotion()
  const target = Number(value) || 0
  const [shown, setShown] = useState(reduce ? target : 0)

  useEffect(() => {
    if (reduce) { setShown(target); return }
    if (!inView) return
    const controls = animate(0, target, {
      duration, ease: [0.16, 1, 0.3, 1],
      onUpdate: v => setShown(v),
    })
    return () => controls.stop()
  }, [inView, target, duration, reduce])

  return (
    <span ref={ref} className={className} style={style}>
      {shown.toFixed(decimals)}{suffix}
    </span>
  )
}

/** A circular score gauge that draws itself in. */
export function ScoreRing({ value = 0, size = 168, stroke = 10, label = 'out of 100', children }) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, amount: 0.5 })
  const reduce = useReducedMotion()
  const r = (size - stroke) / 2
  const pct = Math.max(0, Math.min(100, Number(value) || 0)) / 100
  const id = useRef(`ring-${Math.random().toString(36).slice(2, 8)}`).current

  return (
    <div ref={ref} className="score-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="60%" stopColor="#C9C9D1" />
            <stop offset="100%" stopColor="#6B6B76" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          initial={{ pathLength: reduce ? pct : 0 }}
          animate={{ pathLength: inView || reduce ? pct : 0 }}
          transition={{ duration: reduce ? 0 : 1.6, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
          style={{ filter: 'drop-shadow(0 0 8px rgba(255,255,255,0.35))' }}
        />
      </svg>
      <div className="score-ring-center">
        {children ?? <CountUp value={Math.round(Number(value) || 0)} className="score-ring-num" />}
        {label && <span className="score-ring-of">{label}</span>}
      </div>
    </div>
  )
}

/** A bar that fills to `value`% when it scrolls into view. */
export function GrowBar({ value = 0, weak = false, height }) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, amount: 0.8 })
  const reduce = useReducedMotion()
  const w = `${Math.max(0, Math.min(100, Number(value) || 0))}%`
  return (
    <div ref={ref} className="bar-track" style={height ? { height } : undefined}>
      <motion.div
        className={'bar-fill' + (weak ? ' is-weak-fill' : '')}
        initial={{ width: reduce ? w : '0%' }}
        animate={{ width: inView || reduce ? w : '0%' }}
        transition={{ duration: reduce ? 0 : 1.1, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  )
}

/** Pointer-follow spotlight for a group of cards: sets --mx/--my on each card under the pointer. */
export function useSpotlight() {
  return (e) => {
    const card = e.target.closest?.('.spot')
    if (!card) return
    const r = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${e.clientX - r.left}px`)
    card.style.setProperty('--my', `${e.clientY - r.top}px`)
  }
}

/** Shifts children with the pointer for a layered, 3D parallax feel. Returns motion values. */
export function usePointerParallax(range = 1) {
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 60, damping: 18 })
  const sy = useSpring(y, { stiffness: 60, damping: 18 })
  useEffect(() => {
    if (reduce || !finePointer()) return
    const onMove = (e) => {
      x.set((e.clientX / window.innerWidth - 0.5) * 2 * range)
      y.set((e.clientY / window.innerHeight - 0.5) * 2 * range)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [reduce, range, x, y])
  return { x: sx, y: sy }
}


/** Nav button that turns animation on or off for this browser (overrides the system setting). */
export function MotionToggle({ className = '' }) {
  const { reduced, toggle } = useMotionPref()
  const label = reduced ? 'Turn animations on' : 'Turn animations off'
  return (
    <button type="button" onClick={toggle} className={`icon-btn motion-toggle ${className}`} aria-pressed={!reduced} aria-label={label} title={label}>
      {reduced ? <ZapOff size={17} strokeWidth={1.75} /> : <Zap size={17} strokeWidth={1.75} />}
    </button>
  )
}

/**
 * Pulls its child a few pixels toward the pointer while hovered, then springs
 * back. Used on the main call to action. Off for touch and reduced motion.
 */
export function Magnetic({ strength = 0.28, className = '', children }) {
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 180, damping: 15, mass: 0.4 })
  const sy = useSpring(y, { stiffness: 180, damping: 15, mass: 0.4 })
  if (reduce) return <span className={'magnetic ' + className}>{children}</span>
  const onMove = (e) => {
    if (!finePointer()) return
    const r = e.currentTarget.getBoundingClientRect()
    x.set((e.clientX - (r.left + r.width / 2)) * strength)
    y.set((e.clientY - (r.top + r.height / 2)) * strength)
  }
  const reset = () => { x.set(0); y.set(0) }
  return (
    <motion.span className={'magnetic ' + className} style={{ x: sx, y: sy }} onPointerMove={onMove} onPointerLeave={reset}>
      {children}
    </motion.span>
  )
}

/**
 * A heading whose words slide up from behind a mask, one after another,
 * the first time it scrolls into view. Screen readers get the plain text.
 */
export function MaskHeading({ as = 'h2', text, className = '', delay = 0 }) {
  const reduce = useReducedMotion()
  const Tag = motion[as]
  const words = text.split(' ')
  if (reduce) { const Plain = as; return <Plain className={className}>{text}</Plain> }
  return (
    <Tag
      className={'mask-heading ' + className}
      aria-label={text}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.6 }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.055, delayChildren: delay } } }}
    >
      {words.map((w, i) => (
        <React.Fragment key={i}>
          <span className="mask-word" aria-hidden="true">
            <motion.span
              className="mask-word-inner"
              variants={{
                hidden: { y: '108%', rotate: 4 },
                show: { y: '0%', rotate: 0, transition: { duration: 0.95, ease: [0.19, 1, 0.22, 1] } },
              }}
            >{w}</motion.span>
          </span>{i < words.length - 1 ? ' ' : ''}
        </React.Fragment>
      ))}
    </Tag>
  )
}

/** An editorial section label: a mono index, a hairline, then the name. */
export function Kicker({ n, children, className = '' }) {
  return (
    <span className={'kicker ' + className}>
      <span className="kicker-n">{n}</span>
      <span className="kicker-rule" aria-hidden="true" />
      <span>{children}</span>
    </span>
  )
}
