import React, { useEffect, useRef } from 'react'
import { THREE, makeRenderer, makeStudio, makeDust, webglOK } from '../three/watch3d'
import { buildCore } from '../three/core3d'

/*
 * The scroll section's 3D piece (see three/core3d.js) in a transparent canvas.
 *   progress: framer-motion MotionValue 0→1 from scroll; without it, shown finished.
 *   still:    draw one frame and stop (reduced motion).
 * Renders only while on screen, every animation frame, with motion scaled by
 * frame time so 120Hz screens stay smooth. Falls back to `fallback` without WebGL.
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t

export default function CoreCanvas({ progress, still = false, fallback = null, className = '' }) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const okRef = useRef(webglOK())

  useEffect(() => {
    if (!okRef.current) return
    const wrap = wrapRef.current, canvas = canvasRef.current
    let renderer
    try { renderer = makeRenderer(canvas, { alpha: true }) } catch { return }
    const scene = new THREE.Scene()
    scene.environment = makeStudio(renderer)
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 100)
    const core = buildCore({ lite: true })
    scene.add(core.root)
    const dust = makeDust(260, 3.4)
    scene.add(dust.points)

    let D = 7, w = 1, h = 1
    const cap = Math.min(window.devicePixelRatio || 1, 1.5)
    let quality = 1
    const pr = () => Math.max(0.75, cap * quality)
    const resize = () => {
      const r = wrap.getBoundingClientRect()
      w = Math.max(1, r.width); h = Math.max(1, r.height)
      renderer.setPixelRatio(pr()); renderer.setSize(w, h, false)
      camera.aspect = w / h; camera.updateProjectionMatrix()
      const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      D = Math.max(2.05 / hh, 2.05 / (hh * camera.aspect))
      if (still) draw(0)
    }

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const onMove = (e) => {
      const r = wrap.getBoundingClientRect()
      mouse.tx = clamp01((e.clientX - r.left) / r.width) * 2 - 1
      mouse.ty = clamp01((e.clientY - r.top) / r.height) * 2 - 1
    }

    const target = new THREE.Vector3(0, 0, 0)
    let lastT = 0
    const draw = (time) => {
      const p = progress ? progress.get() : 1
      const dt = lastT ? Math.min(50, time - lastT) : 16.7
      lastT = time
      core.update(p, still ? 4000 : time)

      const ease = 1 - Math.pow(1 - 0.06, dt / 16.7)
      mouse.x += (mouse.tx - mouse.x) * ease; mouse.y += (mouse.ty - mouse.y) * ease
      // the camera swings from a high three-quarter view round to face the finished dial
      const done = smooth((p - 0.55) / 0.35)
      const idle = still ? 0 : Math.sin(time * 0.0003) * 0.05
      const az = lerp(0.55, 0, done) + mouse.x * 0.2 + idle
      const el = lerp(0.42, 0.02, done) - mouse.y * 0.12
      const dist = lerp(D * 1.15, D, done)
      camera.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist)
      camera.lookAt(target)

      scene.environmentRotation.y = -0.6 + p * 2.4 + (still ? 0 : time * 0.00008)
      scene.environmentRotation.x = 0.2 - p * 0.3
      scene.environmentIntensity = 1 + 0.5 * Math.exp(-Math.pow((p - 0.92) / 0.05, 2))

      dust.mat.uniforms.uTime.value = time / 1000
      dust.mat.uniforms.uPull.value = 0.35 * smooth((p - 0.1) / 0.3) * (1 - done * 0.6)
      dust.mat.uniforms.uAlpha.value = 0.65
      dust.mat.uniforms.uPx.value = renderer.getPixelRatio() * 1.6
      renderer.render(scene, camera)
    }

    let raf = 0
    let prevT = 0, acc = 0, n = 0, base = 16.7
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) { prevT = 0; return }
      if (prevT) {
        acc += t - prevT; n++
        if (n === 40) {
          const avg = acc / n
          base = Math.min(base, avg)
          if (avg > base * 1.4 && pr() > 0.75) { quality = Math.max(0.5, quality - 0.15); renderer.setPixelRatio(pr()); renderer.setSize(w, h, false) }
          else if (avg < base * 1.12 && quality < 1) { quality = Math.min(1, quality + 0.1); renderer.setPixelRatio(pr()); renderer.setSize(w, h, false) }
          acc = 0; n = 0
        }
      }
      prevT = t
      draw(t)
    }
    const io = new IntersectionObserver(([e]) => {
      if (still) { if (e.isIntersecting) draw(0); return }
      if (e.isIntersecting && !raf) { prevT = 0; raf = requestAnimationFrame(loop) }
      if (!e.isIntersecting && raf) { cancelAnimationFrame(raf); raf = 0 }
    }, { rootMargin: '120px' })

    resize()
    io.observe(wrap)
    const ro = new ResizeObserver(resize); ro.observe(wrap)
    if (!still) window.addEventListener('pointermove', onMove, { passive: true })

    return () => {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      core.dispose(); dust.dispose(); scene.environment?.dispose(); renderer.dispose()
    }
  }, [progress, still])

  if (!okRef.current) return fallback
  return (
    <div ref={wrapRef} className={'watch3d ' + className} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  )
}
