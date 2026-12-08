import React, { useEffect, useRef, useState } from 'react'

/*
 * Opening titles, played once per browser session on the landing page.
 *
 *   0.0s  darkness, a single silver spark breathes
 *   0.7s  the spark bursts into streams of molten silver that swirl outward
 *   1.5s  the wordmark is struck in, a highlight runs across it, tagline follows
 *   2.9s  the streams are pulled back into a glowing ring
 *   3.5s  the ring opens like an iris and the page shows through
 *
 * Skippable with the button, Esc, Enter, a click or a scroll. Never plays with
 * reduced motion. Canvas 2D only.
 */

const DURATION = 4300
const N = 900

export default function Intro({ onDone }) {
  const canvasRef = useRef(null)
  const rootRef = useRef(null)
  const doneRef = useRef(false)
  const [phase, setPhase] = useState('spark') // spark → burst → title → ring → open
  const [progress, setProgress] = useState(0)

  const finish = () => {
    if (doneRef.current) return
    doneRef.current = true
    try { sessionStorage.setItem('intro-seen', '1') } catch {}
    onDone?.()
  }

  // skip on demand
  useEffect(() => {
    const onKey = (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); skip() } }
    const onWheel = () => skip()
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchmove', onWheel, { passive: true })
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchmove', onWheel)
      html.style.overflow = prev
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const skipAt = useRef(null)
  const skip = () => { if (skipAt.current == null) skipAt.current = performance.now() }

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    let w, h, dpr, cx, cy, R, raf
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = window.innerWidth; h = window.innerHeight
      canvas.width = w * dpr; canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cx = w / 2; cy = h / 2; R = Math.min(w, h) * 0.26
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h)
    }
    resize()
    window.addEventListener('resize', resize)

    // each particle is a drop of molten metal with its own orbit
    const P = Array.from({ length: N }, (_, i) => {
      const a = Math.random() * Math.PI * 2
      return {
        x: cx, y: cy, px: cx, py: cy,
        a, r: 0, sp: 0.6 + Math.random() * 2.2, spin: (Math.random() < 0.5 ? -1 : 1) * (0.006 + Math.random() * 0.02),
        far: 0.5 + Math.random() * 1.1, ring: R * (0.96 + Math.random() * 0.08), ta: a,
        lum: 170 + Math.random() * 85, wob: Math.random() * 6.28,
      }
    })

    const start = performance.now()
    let lastPhase = ''
    const setP = (p) => { if (p !== lastPhase) { lastPhase = p; setPhase(p) } }
    const ease = (t) => t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3)

    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      let t = now - start
      // a skip fast-forwards to the iris
      if (skipAt.current != null) t = Math.max(t, 3500 + (now - skipAt.current) * 1.6)
      setProgress(Math.min(1, t / DURATION))

      if (t < 700) setP('spark')
      else if (t < 1500) setP('burst')
      else if (t < 2900) setP('title')
      else if (t < 3500) setP('ring')
      else setP('open')

      // trails: fade the previous frame instead of clearing it
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = t < 2900 ? 'rgba(0,0,0,0.085)' : 'rgba(0,0,0,0.16)'
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'

      if (t < 700) {
        // the spark: a breathing point of light
        const k = 0.5 + 0.5 * Math.sin(t / 90)
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 22 + k * 10)
        g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.3, 'rgba(220,224,236,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill()
      } else {
        const burst = ease((t - 700) / 1400)
        const pull = ease((t - 2700) / 800)          // 0 → 1 as streams collapse to the ring
        for (const p of P) {
          p.px = p.x; p.py = p.y
          p.a += p.spin * (1 + (1 - pull) * 1.5)
          p.wob += 0.05
          const free = Math.max(w, h) * 0.55 * p.far * burst * (0.85 + 0.15 * Math.sin(p.wob))
          const r = free * (1 - pull) + p.ring * pull
          p.x = cx + Math.cos(p.a) * r
          p.y = cy + Math.sin(p.a) * r * (0.92 + 0.08 * pull)
          if (p.r === 0) { p.px = p.x; p.py = p.y; p.r = 1 }
          const alpha = 0.06 + 0.22 * (1 - Math.abs(p.far - 1)) + pull * 0.2
          ctx.strokeStyle = `rgba(${p.lum},${p.lum + 2},${Math.min(255, p.lum + 12)},${alpha})`
          ctx.lineWidth = 1 + pull * 0.6
          ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke()
        }
        // a hot core that cools as the metal spreads
        const core = Math.max(0, 1 - (t - 700) / 900)
        if (core > 0) {
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 160)
          g.addColorStop(0, `rgba(255,255,255,${0.5 * core})`); g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g; ctx.fillRect(cx - 160, cy - 160, 320, 320)
        }
      }

      // the iris: the ring widens and the page shows through its centre
      const open = ease((t - 3500) / 800)
      if (rootRef.current) {
        const hole = open * Math.hypot(w, h) * 0.6 + (open > 0 ? R * 0.9 : 0)
        rootRef.current.style.setProperty('--hole', `${hole}px`)
        rootRef.current.style.setProperty('--fade', `${1 - ease((t - 3900) / 400)}`)
      }
      if (t >= DURATION) { cancelAnimationFrame(raf); finish() }
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={rootRef} className={'intro is-' + phase} role="dialog" aria-label="Intro" onClick={skip}>
      <canvas ref={canvasRef} className="intro-canvas" aria-hidden="true" />
      <div className="intro-title" aria-hidden="true">
        <div className="intro-word">
          {'InterviewAI'.split('').map((c, i) => <span key={i} style={{ '--i': i }}>{c}</span>)}
        </div>
        <div className="intro-tag"><em>Practice,</em> forged under pressure.</div>
      </div>
      <div className="intro-hud">
        <span className="intro-count">{String(Math.round(progress * 100)).padStart(3, '0')}</span>
        <span className="intro-bar"><i style={{ transform: `scaleX(${progress})` }} /></span>
        <button type="button" className="intro-skip" onClick={(e) => { e.stopPropagation(); skip() }}>Skip intro</button>
      </div>
    </div>
  )
}

export const shouldPlayIntro = () => {
  try { return !sessionStorage.getItem('intro-seen') } catch { return false }
}
