import React, { useEffect, useRef, useState } from 'react'
import { THREE, makeRenderer, makeComposer, makeStudio, buildWatch, makeDust, makeStudioBackdrop, webglOK } from '../three/watch3d'

/*
 * Opening titles, played once per browser session on the landing page.
 * A real-time 3D sequence, about six seconds:
 *
 *   0.0s  darkness; light strips slide across loose chrome parts in the void
 *   1.4s  the parts fly together into a chronograph, the camera swings round
 *   3.3s  the last part lands with a flash; the hands snap to time, title in
 *   5.0s  the camera dives into the glass and the page opens through it
 *
 * Skippable with the button, Esc, Enter, a click or a scroll. Never plays with
 * reduced motion (the landing page doesn't mount it then).
 */

const DURATION = 6000
const T_ASSEMBLE = 1400, T_LANDED = 3300, T_EXIT = 5000

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 4)
const easeIn = (t) => Math.pow(clamp01(t), 3)
const lerp = (a, b, t) => a + (b - a) * t

// order the parts land in, and when (ms)
const LANDING = {
  back: [1400, 2300], case: [1550, 2450], dial: [1750, 2650], indices: [1950, 2800],
  bezel: [2150, 2950], hands: [2350, 3050], crown: [2500, 3150], pushers: [2600, 3200], glass: [2700, 3300],
}

export default function Intro({ onDone }) {
  const canvasRef = useRef(null)
  const rootRef = useRef(null)
  const doneRef = useRef(false)
  const skipAt = useRef(null)
  const [phase, setPhase] = useState('spark')
  const [progress, setProgress] = useState(0)

  const finish = () => {
    if (doneRef.current) return
    doneRef.current = true
    try { sessionStorage.setItem('intro-seen', '1') } catch {}
    onDone?.()
  }
  const skip = () => { if (skipAt.current == null) skipAt.current = performance.now() }

  // skip on demand, lock scrolling while it plays
  useEffect(() => {
    const onKey = (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); skip() } }
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', skip, { passive: true })
    window.addEventListener('touchmove', skip, { passive: true })
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', skip)
      window.removeEventListener('touchmove', skip)
      html.style.overflow = prev
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!webglOK()) { finish(); return }
    const canvas = canvasRef.current
    let renderer
    try { renderer = makeRenderer(canvas) } catch { finish(); return }

    const scene = new THREE.Scene()
    scene.environment = makeStudio(renderer)
    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100)
    const { composer, bloom } = makeComposer(renderer, scene, camera, { strength: 0.7, radius: 0.6, threshold: 0.78 })

    const watch = buildWatch()
    scene.add(watch.root)
    watch.setAssembly(1)
    // the same studio as the page behind it: light shafts, haze, grain
    scene.add(camera)
    const room = makeStudioBackdrop(camera)
    // dust drifting in the light, not a field of stars
    const dust = makeDust(420, 5.5)
    scene.add(dust.points)

    // a soft halo behind the watch, for depth
    const haloTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 256
      const g = c.getContext('2d'); const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128)
      rg.addColorStop(0, 'rgba(200,205,220,0.55)'); rg.addColorStop(0.4, 'rgba(120,125,140,0.18)'); rg.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = rg; g.fillRect(0, 0, 256, 256)
      return new THREE.CanvasTexture(c)
    })()
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
    halo.position.z = -1.6
    scene.add(halo)

    let w = 0, h = 0, D = 7.4
    const resize = () => {
      w = window.innerWidth; h = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75)
      renderer.setPixelRatio(dpr); renderer.setSize(w, h, false)
      composer.setPixelRatio(dpr); composer.setSize(w, h)
      camera.aspect = w / h
      // keep the watch a sensible size on tall phones
      camera.fov = w / h < 0.8 ? 46 : 32
      camera.updateProjectionMatrix()
      room.fit()
      // distance that frames the whole watch (bow included) in the upper part of the screen
      const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      D = Math.max(3.2 / hh, 1.45 / (hh * camera.aspect))
    }
    resize()
    window.addEventListener('resize', resize)

    const start = performance.now()
    let lastPhase = '', lastPct = -1, raf
    const setP = (p) => { if (p !== lastPhase) { lastPhase = p; setPhase(p) } }
    const target = new THREE.Vector3()

    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      let t = now - start
      if (skipAt.current != null) t = Math.max(t, T_EXIT + (now - skipAt.current) * 1.4)
      const pct = Math.round(Math.min(1, t / DURATION) * 100)
      if (pct !== lastPct) { lastPct = pct; setProgress(pct / 100) }

      setP(t < T_ASSEMBLE ? 'spark' : t < T_LANDED ? 'burst' : t < T_EXIT ? 'title' : 'open')

      // parts fly in, one after another
      const k = {}
      for (const name in LANDING) {
        const [a, b] = LANDING[name]
        k[name] = 1 - easeInOut(clamp01((t - a) / (b - a)))
      }
      watch.setAssembly(k)

      // hands: the chronograph races while it builds, then settles on the time
      const settle = easeOut((t - 2900) / 900)
      const now12 = new Date(); const real = now12.getHours() % 12 * 3600 + now12.getMinutes() * 60 + now12.getSeconds() + now12.getMilliseconds() / 1000
      const spin = (1 - settle) * t * 0.9
      watch.setTime(real + spin * 60, t * 0.02 + spin * 40)

      // the light: strips slide across the metal; one fast sweep at the landing
      const flash = Math.exp(-Math.pow((t - T_LANDED) / 220, 2))
      scene.environmentRotation.y = -1.2 + t * 0.00045 + easeInOut(clamp01((t - 3000) / 700)) * 1.4
      scene.environmentRotation.x = 0.25 - t * 0.00004
      scene.environmentIntensity = lerp(0.15, 1, easeOut(t / 1600)) + flash * 0.35
      bloom.strength = 0.55 + flash * 0.7 + easeIn((t - T_EXIT) / 900) * 2.5
      renderer.toneMappingExposure = 1.05 + easeIn((t - T_EXIT - 300) / 700) * 3

      // camera: low and close on the loose parts → swing round to face it → dive in
      const swing = easeInOut(clamp01((t - 600) / 3200))
      const az = lerp(-0.95, 0.12, swing) + Math.sin(t * 0.0006) * 0.04
      const el = lerp(-0.42, 0.06, swing)
      let dist = lerp(D * 0.5, D * 0.78, swing)
      const settleT = easeInOut(clamp01((t - T_LANDED) / 1500))
      dist = lerp(dist, D, settleT)
      dist = lerp(dist, 0.55, easeIn((t - T_EXIT) / 900))
      const lift = lerp(0.3, -0.72, settleT) * (1 - easeIn((t - T_EXIT) / 600))
      camera.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist + lift, Math.cos(az) * Math.cos(el) * dist)
      target.set(0, lift, 0)
      camera.lookAt(target)
      watch.root.rotation.z = lerp(0.5, 0, swing)

      dust.mat.uniforms.uTime.value = t / 1000
      dust.mat.uniforms.uPull.value = 0.35 * easeInOut(clamp01((t - 2200) / 1400)) * (1 - easeIn((t - T_EXIT) / 600))
      dust.mat.uniforms.uAlpha.value = 0.4 * easeOut(t / 900)
      room.mat.uniforms.uTime.value = t / 1000
      room.mat.uniforms.uLight.value = easeOut(t / 1400)
      dust.mat.uniforms.uPx.value = renderer.getPixelRatio() * (w < 700 ? 1.4 : 2)
      halo.material.opacity = easeOut((t - 2600) / 1200) * 0.55

      composer.render()

      // the page shows through an opening iris as we pass through the glass
      const open = easeOut((t - T_EXIT - 350) / 650)
      if (rootRef.current) {
        rootRef.current.style.setProperty('--hole', `${open * Math.hypot(w, h) * 0.75}px`)
        rootRef.current.style.setProperty('--fade', `${1 - easeOut((t - T_EXIT - 650) / 350)}`)
      }
      if (t >= DURATION) { cancelAnimationFrame(raf); finish() }
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      watch.dispose(); dust.dispose(); room.dispose(); haloTex.dispose(); halo.geometry.dispose(); halo.material.dispose()
      scene.environment?.dispose()
      composer.dispose?.()
      renderer.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={rootRef} className={'intro intro-3d is-' + phase} role="dialog" aria-label="Intro" onClick={skip}>
      <canvas ref={canvasRef} className="intro-canvas" aria-hidden="true" />
      <div className="intro-scan" aria-hidden="true" />
      <div className="intro-title" aria-hidden="true">
        <div className="intro-word">
          {'InterviewAI'.split('').map((c, i) => <span key={i} style={{ '--i': i }}>{c}</span>)}
        </div>
        <div className="intro-tag"><em>Practice,</em> forged under pressure.</div>
      </div>
      <div className="intro-hud">
        <span className="intro-count">{String(Math.round(progress * 100)).padStart(3, '0')}</span>
        <span className="intro-bar"><i style={{ transform: `scaleX(${progress})` }} /></span>
        <span className="intro-cap">{phase === 'spark' ? 'Calibrating' : phase === 'burst' ? 'Assembling' : 'Ready'}</span>
        <button type="button" className="intro-skip" onClick={(e) => { e.stopPropagation(); skip() }}>Skip intro</button>
      </div>
    </div>
  )
}
