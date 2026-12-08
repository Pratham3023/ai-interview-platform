import React, { useEffect, useRef } from 'react'

/*
 * Signal ridgelines: rows of voice-like waveforms stacked into a landscape,
 * drawn back to front so each row hides the one behind it. Peaks gather
 * toward the middle like speech energy, breathe slowly over time, lean toward
 * the pointer, and roll forward as the page scrolls.
 *
 * Plain canvas 2D, no dependencies. Stops drawing when the tab is hidden or
 * the canvas is off screen; with reduced motion it paints one still frame.
 */

const ROWS = 30
const STEP = 6            // px between samples along a row
const TAU = Math.PI * 2

// cheap smooth pseudo-noise: a few detuned sines per row
function wave(x, t, seed) {
  return (
    Math.sin(x * 0.021 + t * 0.9 + seed * 1.7) * 0.55 +
    Math.sin(x * 0.047 - t * 1.3 + seed * 3.1) * 0.3 +
    Math.sin(x * 0.11 + t * 2.1 + seed * 5.3) * 0.15
  )
}

export default function Ridgelines({ reduced = false, scrollRef, className = '' }) {
  const canvasRef = useRef(null)
  const pointer = useRef({ x: 0.5, active: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    let w = 0, h = 0, dpr = 1, raf = 0, visible = true, last = 0
    const seeds = Array.from({ length: ROWS }, (_, i) => (i * 0.6180339) % 1 * 10)

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth; h = canvas.clientHeight
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const draw = (time) => {
      const t = time / 1000
      const scroll = scrollRef?.current ?? 0
      ctx.clearRect(0, 0, w, h)
      const top = h * 0.08
      const gap = (h * 0.86) / ROWS
      const cx = w * (0.5 + Math.sin(t * 0.07) * 0.08)
      const px = pointer.current.x * w
      const pAct = pointer.current.active

      for (let r = 0; r < ROWS; r++) {
        const depth = r / (ROWS - 1)               // 0 = far, 1 = near
        const baseY = top + r * gap
        const amp = gap * (2.2 + depth * 3.2)
        // rows "speak" in turn: a slow pulse that travels toward the viewer
        const talk = 0.55 + 0.45 * Math.sin(t * 0.8 - r * 0.35 + scroll * 0.004)
        const spread = w * (0.16 + depth * 0.1)
        const phase = t * 0.6 + scroll * 0.0025

        ctx.beginPath()
        ctx.moveTo(-10, baseY)
        for (let x = -10; x <= w + 10; x += STEP) {
          const dx = (x - cx) / spread
          const env = Math.exp(-dx * dx)            // energy gathers in the middle
          const pdx = (x - px) / (w * 0.08)
          const lean = pAct * Math.exp(-pdx * pdx) * 0.9
          const n = Math.abs(wave(x, phase, seeds[r]))
          const y = baseY - amp * (env * talk * n + lean * (0.4 + n * 0.6)) - env * amp * 0.12
          ctx.lineTo(x, y)
        }
        ctx.lineTo(w + 10, h + 10)
        ctx.lineTo(-10, h + 10)
        ctx.closePath()
        ctx.fillStyle = '#000'
        ctx.fill()
        const a = 0.12 + depth * 0.62
        ctx.strokeStyle = `rgba(236, 238, 246, ${a})`
        ctx.lineWidth = 0.8 + depth * 0.9
        ctx.stroke()
      }
    }

    const loop = (time) => {
      raf = requestAnimationFrame(loop)
      if (!visible || document.hidden) return
      if (time - last < 1000 / 50) return          // ~50 fps is plenty for a backdrop
      last = time
      pointer.current.active *= 0.985
      draw(time)
    }

    resize()
    const ro = new ResizeObserver(() => { resize(); if (reduced) draw(4000) })
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting })
    io.observe(canvas)
    const onMove = (e) => {
      pointer.current.x = e.clientX / window.innerWidth
      pointer.current.active = Math.min(1, pointer.current.active + 0.08)
    }

    if (reduced) {
      draw(4000)
    } else {
      window.addEventListener('pointermove', onMove, { passive: true })
      raf = requestAnimationFrame(loop)
    }
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect(); io.disconnect()
      window.removeEventListener('pointermove', onMove)
    }
  }, [reduced, scrollRef])

  return <canvas ref={canvasRef} className={`ridgelines ${className}`} aria-hidden="true" />
}
