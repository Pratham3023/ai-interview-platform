import React, { useEffect, useRef } from 'react'

/*
 * A quiet field of stars behind the landing page. Three depth layers drift
 * at different speeds as you scroll, and a few stars twinkle. A handful of
 * the near ones are drawn as small soft squares for a bit of texture.
 *
 * Canvas 2D, fixed behind everything. Pauses when the tab is hidden; with
 * reduced motion it paints one still frame.
 */

const LAYERS = [
  { count: 140, size: [0.5, 1.0], alpha: [0.18, 0.45], speed: 0.04 },
  { count: 70,  size: [0.8, 1.5], alpha: [0.3, 0.7],  speed: 0.09 },
  { count: 22,  size: [1.4, 2.4], alpha: [0.45, 0.9], speed: 0.16 },
]

const rand = (a, b) => a + Math.random() * (b - a)

export default function Starfield({ reduced = false }) {
  const ref = useRef(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    let w = 0, h = 0, dpr = 1, raf = 0
    let stars = []

    const seed = () => {
      stars = []
      const area = (w * h) / (1440 * 900)
      LAYERS.forEach((L, li) => {
        const n = Math.round(L.count * Math.max(0.45, area))
        for (let i = 0; i < n; i++) {
          stars.push({
            x: Math.random() * w, y: Math.random() * h, layer: li,
            r: rand(...L.size), a: rand(...L.alpha), speed: L.speed,
            tw: Math.random() < 0.35 ? rand(0.6, 1.8) : 0, ph: Math.random() * 6.28,
            sq: false,
          })
        }
      })
    }

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = window.innerWidth; h = window.innerHeight
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      seed()
    }

    const draw = (t) => {
      const sy = window.scrollY
      ctx.clearRect(0, 0, w, h)
      for (const s of stars) {
        let y = (s.y - sy * s.speed) % h
        if (y < 0) y += h
        const x = (s.x + t * 0.004 * (s.layer + 1)) % w
        const a = s.tw ? s.a * (0.55 + 0.45 * Math.sin(t / 1000 * s.tw + s.ph)) : s.a
        ctx.fillStyle = `rgba(232, 234, 242, ${a})`
        if (s.sq) {
          ctx.globalAlpha = 0.5
          ctx.fillRect(x - s.r * 1.6, y - s.r * 1.6, s.r * 3.2, s.r * 3.2)
          ctx.globalAlpha = 1
        } else {
          ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.2832); ctx.fill()
        }
      }
    }

    let last = 0
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || t - last < 1000 / 45) return
      last = t
      draw(t)
    }

    resize()
    const onResize = () => { resize(); if (reduced) draw(0) }
    window.addEventListener('resize', onResize)
    if (reduced) {
      draw(0)
      const onScroll = () => draw(0)
      window.addEventListener('scroll', onScroll, { passive: true })
      return () => { window.removeEventListener('resize', onResize); window.removeEventListener('scroll', onScroll) }
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize) }
  }, [reduced])

  return <canvas ref={ref} className="starfield" aria-hidden="true" />
}
