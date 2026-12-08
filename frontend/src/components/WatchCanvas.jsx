import React, { useEffect, useRef } from 'react'
import { THREE, makeRenderer, makeStudio, buildWatch, makeDust, webglOK } from '../three/watch3d'

/*
 * The chrome chronograph in a transparent canvas.
 *   progress: a framer-motion MotionValue 0→1 (scroll) that assembles it,
 *             or nothing for a finished watch.
 *   still:    draw one frame and stop (reduced motion).
 * Renders only while on screen. Straight to the canvas (no bloom pass), so
 * the transparent background survives. Falls back to `fallback` without WebGL.
 */

// where in the scroll each part flies home
const PARTS = {
  back: [0.0, 0.14], case: [0.04, 0.2], dial: [0.1, 0.26], indices: [0.18, 0.36], bezel: [0.28, 0.46],
  hands: [0.46, 0.62], crown: [0.56, 0.7], pushers: [0.62, 0.76], glass: [0.72, 0.88],
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t

export default function WatchCanvas({ progress, still = false, fallback = null, className = '' }) {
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
    const watch = buildWatch({ lite: true })
    scene.add(watch.root)
    const dust = makeDust(220, 3.2)
    scene.add(dust.points)

    let D = 6, w = 1, h = 1
    // resolution: capped, and lowered on the fly if frames run long
    const cap = Math.min(window.devicePixelRatio || 1, 1.5)
    let quality = 1
    const pr = () => Math.max(0.75, cap * quality)
    const resize = () => {
      const r = wrap.getBoundingClientRect()
      w = Math.max(1, r.width); h = Math.max(1, r.height)
      renderer.setPixelRatio(pr()); renderer.setSize(w, h, false)
      camera.aspect = w / h; camera.updateProjectionMatrix()
      const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      D = Math.max(1.55 / hh, 1.25 / (hh * camera.aspect))
      if (still) draw(0)
    }

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const onMove = (e) => {
      const r = wrap.getBoundingClientRect()
      mouse.tx = clamp01((e.clientX - r.left) / r.width) * 2 - 1
      mouse.ty = clamp01((e.clientY - r.top) / r.height) * 2 - 1
    }

    const target = new THREE.Vector3(0, 0.31, 0)
    let lastP = -1, lastMx = 0, lastMy = 0, frameNo = 0
    const draw = (time) => {
      const p = progress ? progress.get() : 1
      // when nothing is moving but the second hand, 30fps is plenty
      const moving = Math.abs(p - lastP) > 1e-4 || Math.abs(mouse.tx - lastMx) + Math.abs(mouse.ty - lastMy) > 1e-3 || Math.abs(mouse.tx - mouse.x) + Math.abs(mouse.ty - mouse.y) > 2e-3
      lastP = p; lastMx = mouse.tx; lastMy = mouse.ty
      if (!still && !moving && (frameNo++ & 1)) return
      const k = {}
      for (const name in PARTS) { const [a, b] = PARTS[name]; k[name] = 1 - smooth((p - a) / (b - a)) }
      watch.setAssembly(k)

      const d = new Date()
      const real = (d.getHours() % 12) * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000
      watch.setTime(still ? 10 * 3600 + 600 + 30 : real, still ? 0 : time / 1000)

      mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06
      const built = smooth((p - 0.05) / 0.8)
      const idle = still ? 0 : Math.sin(time * 0.00035) * 0.06
      const az = lerp(-0.75, 0.1, built) + mouse.x * 0.22 + idle
      const el = lerp(-0.62, 0.04, built) - mouse.y * 0.14
      const dist = lerp(D * 1.12, D, built)
      camera.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist + 0.31, Math.cos(az) * Math.cos(el) * dist)
      camera.lookAt(target)
      watch.root.rotation.z = lerp(0.45, 0, built)

      // light strips glide over the metal as you scroll, plus a slow drift
      scene.environmentRotation.y = -0.9 + p * 2.2 + (still ? 0 : time * 0.00008)
      scene.environmentRotation.x = 0.15 - p * 0.25
      scene.environmentIntensity = 1 + 0.6 * Math.exp(-Math.pow((p - 0.9) / 0.05, 2))

      dust.mat.uniforms.uTime.value = time / 1000
      dust.mat.uniforms.uPull.value = 0.25 * built
      dust.mat.uniforms.uAlpha.value = 0.7
      dust.mat.uniforms.uPx.value = renderer.getPixelRatio() * 1.6
      renderer.render(scene, camera)
    }

    let raf = 0, visible = false
    let prevT = 0, acc = 0, n = 0
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) { prevT = 0; return }
      // adaptive resolution: average the frame gap over 40 frames
      if (prevT) {
        acc += t - prevT; n++
        if (n === 40) {
          const avg = acc / n
          if (avg > 19 && pr() > 0.75) { quality = Math.max(0.5, quality - 0.15); renderer.setPixelRatio(pr()); renderer.setSize(w, h, false) }
          else if (avg < 13 && quality < 1) { quality = Math.min(1, quality + 0.1); renderer.setPixelRatio(pr()); renderer.setSize(w, h, false) }
          acc = 0; n = 0
        }
      }
      prevT = t
      draw(t)
    }
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      if (still) { if (visible) draw(0); return }
      if (visible && !raf) { prevT = 0; raf = requestAnimationFrame(loop) }
      if (!visible && raf) { cancelAnimationFrame(raf); raf = 0 }
    }, { rootMargin: '120px' })

    resize()
    io.observe(wrap)
    const ro = new ResizeObserver(resize); ro.observe(wrap)
    if (!still) window.addEventListener('pointermove', onMove, { passive: true })

    return () => {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      watch.dispose(); dust.dispose(); scene.environment?.dispose(); renderer.dispose()
    }
  }, [progress, still])

  if (!okRef.current) return fallback
  return (
    <div ref={wrapRef} className={'watch3d ' + className} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  )
}
