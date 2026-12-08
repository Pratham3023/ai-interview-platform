import React, { useEffect, useRef } from 'react'

/*
 * The landing page's backdrop: a dark photo studio. Two soft light shafts
 * fall from above, fine dust drifts through the air and lights up as it
 * crosses a shaft, a few out-of-focus motes float close to the lens, and a
 * film grain sits over everything.
 *
 * Built to be cheap: the shafts and grain are plain CSS layers (painted once,
 * swayed on the compositor), and the dust is ~150 sprites on a 2D canvas at
 * the display's refresh rate (motion is scaled by frame time, so 60, 120 and
 * 144Hz screens drift at the same speed) and device-pixel-ratio 1.
 * Reduced motion paints one still frame.
 */

// shafts: apex x (share of width), apex y (px above the top), tilt and half-width in degrees
const BEAMS = [
  { x: 0.24, y: -140, tilt: 14, half: 7, k: 1 },
  { x: 0.7, y: -220, tilt: -10, half: 5, k: 0.7 },
]
const DEG = Math.PI / 180

function sprite(size, soft) {
  const c = document.createElement('canvas'); c.width = c.height = size
  const g = c.getContext('2d'); const r = size / 2
  const rg = g.createRadialGradient(r, r, 0, r, r, r)
  if (soft) { // out-of-focus disc: flat body, slightly brighter rim
    rg.addColorStop(0, 'rgba(235,238,245,0.18)'); rg.addColorStop(0.78, 'rgba(235,238,245,0.22)')
    rg.addColorStop(0.9, 'rgba(235,238,245,0.3)'); rg.addColorStop(1, 'rgba(235,238,245,0)')
  } else {
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.35, 'rgba(240,242,248,0.55)'); rg.addColorStop(1, 'rgba(240,242,248,0)')
  }
  g.fillStyle = rg; g.fillRect(0, 0, size, size)
  return c
}

export default function StudioBackdrop({ reduced = false, paused = false }) {
  const ref = useRef(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const dot = sprite(32, false), bokeh = sprite(128, true)
    let w = 0, h = 0, motes = []

    const seed = () => {
      const n = Math.round(Math.min(170, 70 + (w * h) / 14000))
      motes = Array.from({ length: n }, (_, i) => {
        const near = i < 4 // a handful of big, blurred motes close to the lens
        return {
          x: Math.random() * w, y: Math.random() * h,
          z: near ? 1 : Math.random() * 0.8, near,
          vx: (Math.random() - 0.5) * 0.12, vy: -0.03 - Math.random() * 0.1,
          ph: Math.random() * 6.28, fq: 0.2 + Math.random() * 0.5,
        }
      })
    }
    const resize = () => {
      w = window.innerWidth; h = window.innerHeight
      canvas.width = w; canvas.height = h
      seed()
    }

    // how much light a point gets from the shafts (0..1)
    const light = (x, y, t) => {
      let L = 0
      for (let i = 0; i < BEAMS.length; i++) {
        const b = BEAMS[i]
        const ax = b.x * w, ay = b.y
        const sway = Math.sin(t * 0.00012 + i * 2) * 1.5
        const ang = Math.atan2(x - ax, y - ay) / DEG + b.tilt + sway // 0 = straight down the shaft
        const edge = Math.max(0, 1 - Math.abs(ang) / b.half)
        const fall = Math.max(0, 1 - (y - ay) / (h * 1.1))
        L += edge * edge * (0.35 + 0.65 * fall) * b.k
      }
      return Math.min(1, L)
    }

    const draw = (t, still = false, f = 1) => {
      ctx.clearRect(0, 0, w, h)
      const sy = window.scrollY
      for (const m of motes) {
        if (!still) {
          m.ph += 0.01 * m.fq * f
          m.x += (m.vx + Math.sin(m.ph) * 0.08 * (0.4 + m.z)) * f
          m.y += (m.vy * (0.4 + m.z) + Math.cos(m.ph * 0.7) * 0.05) * f
          if (m.y < -40) { m.y = h + 40; m.x = Math.random() * w }
          if (m.x < -40) m.x = w + 40; else if (m.x > w + 40) m.x = -40
        }
        // nearer motes move a little more with scroll
        let y = (m.y - sy * 0.04 * m.z) % (h + 80); if (y < -40) y += h + 80
        const L = light(m.x, y, t)
        if (m.near) {
          const s = 70 + m.z * 60
          ctx.globalAlpha = 0.08 + L * 0.35
          ctx.drawImage(bokeh, m.x - s / 2, y - s / 2, s, s)
        } else {
          const a = 0.05 + L * (0.5 + 0.5 * m.z) * (0.7 + 0.3 * Math.sin(t * 0.002 * m.fq + m.ph))
          if (a < 0.03) continue
          const s = 2 + m.z * 5
          ctx.globalAlpha = a
          ctx.drawImage(dot, m.x - s / 2, y - s / 2, s, s)
        }
      }
      ctx.globalAlpha = 1
    }

    resize()
    const onResize = () => { resize(); if (reduced) draw(0, true) }
    window.addEventListener('resize', onResize)
    if (reduced) {
      draw(0, true)
      const onScroll = () => draw(0, true)
      window.addEventListener('scroll', onScroll, { passive: true })
      return () => { window.removeEventListener('resize', onResize); window.removeEventListener('scroll', onScroll) }
    }
    let raf = 0, last = 0
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || pausedRef.current) { last = 0; return }
      // f: frames' worth of motion at the original 30fps tuning
      const f = last ? Math.min(3, (t - last) / (1000 / 30)) : 1
      last = t
      draw(t, false, f)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize) }
  }, [reduced])

  return (
    <div className="studio-bg" aria-hidden="true">
      <div className="studio-base" />
      {BEAMS.map((b, i) => (
        <div key={i} className="studio-beam" style={{ '--x': `${b.x * 100}%`, '--y': `${b.y}px`, '--tilt': `${b.tilt}deg`, '--half': `${b.half}deg`, '--k': b.k, '--i': i }} />
      ))}
      <canvas ref={ref} className="studio-dust" />
      <div className="studio-grain" />
      <div className="studio-vignette" />
    </div>
  )
}
