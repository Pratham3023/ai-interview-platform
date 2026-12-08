import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

/*
 * A chrome chronograph-stopwatch, built from real geometry and lit by a
 * studio of soft-box strips, so the metal shows the long bright reflections
 * you see in watch photography. Shared by the intro and the scroll section.
 *
 * Everything faces +Z, radius 1. Each part is its own group so it can be
 * flown in from an exploded position (see setAssembly).
 */

const TAU = Math.PI * 2

/* ── renderer + post ─────────────────────────────────────────────── */

export function makeRenderer(canvas, { alpha = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(0x000000, alpha ? 0 : 1)
  return renderer
}

export function makeComposer(renderer, scene, camera, { strength = 0.55, radius = 0.55, threshold = 0.82 } = {}) {
  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), strength, radius, threshold)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  return { composer, bloom }
}

/* A photo studio in a box: black walls, a few bright soft-boxes. */
export function makeStudio(renderer) {
  const s = new THREE.Scene()
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x050507, side: THREE.BackSide }))
  s.add(dome)
  const box = (w, h, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k * 1.04), side: THREE.DoubleSide }))
    m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m)
  }
  box(14, 2.2, 5.0, [0, 7, 3])       // long overhead strip
  box(1.4, 10, 3.6, [-7, 0.5, 3.5])  // left strip
  box(1.0, 9, 2.4, [7, 1, -1])       // right rim
  box(10, 0.7, 1.6, [0, -5, 6])      // low front kicker
  box(9, 0.5, 0.9, [1, 3, 9])        // thin front strip, a clean streak on the glass
  box(2, 2, 4.0, [-3, 4, -6])        // hot spot behind, for edge glints
  const pm = new THREE.PMREMGenerator(renderer)
  const tex = pm.fromScene(s, 0.035).texture
  pm.dispose()
  s.traverse(o => { o.geometry?.dispose(); o.material?.dispose() })
  return tex
}

/* ── textures drawn on canvas ────────────────────────────────────── */

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size
  const g = c.getContext('2d')
  draw(g, size)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

const MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace'
const SANS = '"Inter", "Helvetica Neue", Arial, sans-serif'

function dialTexture() {
  return canvasTex(2048, (g, S) => {
    const c = S / 2, R = S / 2
    // sunburst: thousands of fine wedges in two near-black greys
    g.fillStyle = '#16181c'; g.fillRect(0, 0, S, S)
    for (let i = 0; i < 720; i++) {
      const a0 = (i / 720) * TAU, a1 = ((i + 1) / 720) * TAU
      const v = 44 + 16 * Math.abs(Math.sin(i * 0.5)) + ((i * 37) % 9)
      g.fillStyle = `rgb(${v},${v + 1},${v + 4})`
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, R, a0, a1 + 0.002); g.fill()
    }
    // light falloff toward the rim
    const rg = g.createRadialGradient(c, c, 0, c, c, R)
    rg.addColorStop(0, 'rgba(255,255,255,0.07)'); rg.addColorStop(0.7, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.55)')
    g.fillStyle = rg; g.fillRect(0, 0, S, S)

    // minute track
    g.save(); g.translate(c, c)
    for (let i = 0; i < 300; i++) {
      const a = (i / 300) * TAU
      const major = i % 25 === 0, mid = i % 5 === 0
      g.save(); g.rotate(a)
      g.fillStyle = major ? '#f4f5f8' : mid ? '#c9cbd2' : 'rgba(200,203,210,0.45)'
      const len = major ? 0.065 : mid ? 0.04 : 0.022
      const w = major ? 7 : mid ? 4 : 2
      g.fillRect(-w / 2, -R * 0.975, w, R * len)
      g.restore()
    }
    g.strokeStyle = 'rgba(220,222,230,0.35)'; g.lineWidth = 2
    g.beginPath(); g.arc(0, 0, R * 0.905, 0, TAU); g.stroke()

    // five-minute numerals on the track
    g.fillStyle = '#d9dbe2'; g.font = `500 ${S * 0.026}px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle'
    for (let i = 1; i <= 12; i++) {
      const a = (i / 12) * TAU - Math.PI / 2
      g.save(); g.translate(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86); g.rotate(a + Math.PI / 2)
      g.fillText(String(i * 5).padStart(2, '0'), 0, 0); g.restore()
    }

    // three sub-dials with concentric "snailed" grooves
    const sub = (x, y, label, n) => {
      const r = R * 0.2
      g.save(); g.translate(x * R, y * R)
      for (let k = r; k > 0; k -= 3.2) {
        g.strokeStyle = k % 6.4 < 3.2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.25)'
        g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, k, 0, TAU); g.stroke()
      }
      g.strokeStyle = 'rgba(230,232,238,0.7)'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke()
      for (let i = 0; i < n * 5; i++) {
        const a = (i / (n * 5)) * TAU
        g.save(); g.rotate(a); g.fillStyle = i % 5 ? 'rgba(220,222,230,0.5)' : '#eef0f4'
        g.fillRect(-1.5, -r * 0.97, i % 5 ? 3 : 5, r * (i % 5 ? 0.1 : 0.18)); g.restore()
      }
      g.fillStyle = '#c2c4cc'; g.font = `600 ${S * 0.0125}px ${MONO}`
      g.fillText(label, 0, r * 0.45)
      g.restore()
    }
    sub(-0.42, 0, 'APTITUDE', 6)
    sub(0.42, 0, 'ROLE', 6)
    sub(0, 0.42, 'CODE', 4)

    // brand
    g.fillStyle = '#f2f3f6'; g.font = `600 ${S * 0.038}px ${SANS}`
    g.fillText('InterviewAI', 0, -R * 0.42)
    g.fillStyle = '#9fa2ab'; g.font = `500 ${S * 0.0135}px ${MONO}`
    g.fillText('CHRONOGRAPH  ·  FOUR ROUNDS', 0, -R * 0.33)
    g.fillStyle = '#7d808a'; g.fillText('FOLLOW-UPS ADAPTIVE', 0, R * 0.7)
    g.restore()
  })
}

function bezelTexture() {
  return canvasTex(2048, (g, S) => {
    const c = S / 2
    // glossy black ceramic insert with a faint radial brushing
    g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, S, S)
    g.save(); g.translate(c, c)
    const rIn = c * (0.87 / 0.962), rOut = c
    for (let i = 0; i < 360; i++) {
      g.save(); g.rotate((i / 360) * TAU)
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.0)'
      g.fillRect(-2, -rOut, 4, rOut - rIn); g.restore()
    }
    // tachymeter-style scale, engraved in silver
    const mid = (rIn + rOut) / 2
    g.fillStyle = '#d6d8de'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.font = `600 ${S * 0.03}px ${MONO}`
    const nums = [60, 70, 80, 90, 100, 120, 150, 200, 250, 300, 400, 500]
    nums.forEach((n, i) => {
      const a = (i / nums.length) * TAU - Math.PI / 2 + 0.12
      g.save(); g.rotate(a + Math.PI / 2); g.translate(0, -mid); g.fillText(String(n), 0, 0); g.restore()
    })
    for (let i = 0; i < 120; i++) {
      g.save(); g.rotate((i / 120) * TAU)
      g.fillStyle = i % 10 ? 'rgba(214,216,222,0.55)' : '#e8e9ee'
      g.fillRect(-1.5, -rOut + 6, 3, i % 10 ? 18 : 34); g.restore()
    }
    g.font = `600 ${S * 0.018}px ${MONO}`
    g.save(); g.rotate(Math.PI * 0.94); g.translate(0, -mid); g.fillText('TACHYMETRE', 0, 0); g.restore()
    g.restore()
  })
}

/* ── geometry helpers ────────────────────────────────────────────── */

const latheGeo = (pts, seg = 160) => {
  const geo = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg)
  geo.rotateX(Math.PI / 2)     // lathe axis Y → Z (front of the watch faces +Z)
  return geo
}

function handShape(len, w, tail) {
  const s = new THREE.Shape()
  s.moveTo(0, -tail)
  s.lineTo(w * 0.7, -tail * 0.6)
  s.lineTo(w, 0)
  s.lineTo(w * 0.35, len * 0.92)
  s.lineTo(0, len)
  s.lineTo(-w * 0.35, len * 0.92)
  s.lineTo(-w, 0)
  s.lineTo(-w * 0.7, -tail * 0.6)
  s.closePath()
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 })
  return geo
}

function flutedCylinder(r, h, flutes, depth) {
  const geo = new THREE.CylinderGeometry(r, r, h, flutes * 4, 1, false)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const a = Math.atan2(z, x), rr = Math.hypot(x, z)
    if (rr < r * 0.5) continue
    const k = 1 - depth * (0.5 + 0.5 * Math.cos(a * flutes))
    p.setX(i, x * k); p.setZ(i, z * k)
  }
  geo.computeVertexNormals()
  return geo
}

/* ── the watch ───────────────────────────────────────────────────── */

/**
 * lite: standard (single-lobe) materials and fewer segments. Used for the
 * always-on scroll section; the short intro keeps the full clear-coat look.
 */
export function buildWatch({ lite = false } = {}) {
  const mat = (base, phys = {}) => lite ? new THREE.MeshStandardMaterial(base) : new THREE.MeshPhysicalMaterial({ ...base, ...phys })
  const polished = mat({ color: 0xe9ebf0, metalness: 1, roughness: 0.12 }, { clearcoat: 0.4, clearcoatRoughness: 0.08 })
  const brushed = mat({ color: 0xc9ccd3, metalness: 1, roughness: 0.34 })
  // satin: for indices and hands, so they read against the dark dial from any angle
  const satin = mat({ color: 0xf4f5f8, metalness: 1, roughness: 0.24, emissive: 0x9a9da6, emissiveIntensity: 0.18 }, { clearcoat: 0.6 })
  const dialMat = mat({ map: dialTexture(), metalness: 0.3, roughness: lite ? 0.36 : 0.42 }, { clearcoat: 0.8, clearcoatRoughness: 0.15 })
  const bezelMat = mat({ map: bezelTexture(), metalness: 0.15, roughness: lite ? 0.18 : 0.22 }, { clearcoat: 1, clearcoatRoughness: 0.05 })
  const glassMat = mat({ color: 0x000000, metalness: 0, roughness: 0.0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 1.5 }, { clearcoat: 1, clearcoatRoughness: 0, specularIntensity: 1 })
  const SEG = lite ? 96 : 160
  const lathe = (pts) => latheGeo(pts, SEG)

  const root = new THREE.Group()
  const parts = {}
  const part = (name) => { const g = new THREE.Group(); g.name = name; root.add(g); parts[name] = g; return g }

  // case back: stepped, brushed, with engraved rings
  const back = part('back')
  back.add(new THREE.Mesh(lathe([[0, -0.24], [0.5, -0.24], [0.52, -0.235], [0.6, -0.235], [0.62, -0.228], [0.74, -0.226], [0.76, -0.215], [0.88, -0.205], [0.93, -0.18]]), brushed))

  // middle case: a polished, rounded band
  const mid = part('case')
  mid.add(new THREE.Mesh(lathe([[0.93, -0.18], [0.985, -0.165], [1.02, -0.12], [1.04, -0.05], [1.042, 0], [1.03, 0.04], [0.99, 0.055]]), polished))

  // dial and the applied indices
  const dial = part('dial')
  const dialDisk = new THREE.Mesh(new THREE.CircleGeometry(0.86, SEG), dialMat)
  dialDisk.position.z = 0.0
  dial.add(dialDisk)
  // a sloped chapter ring between dial and bezel
  dial.add(new THREE.Mesh(lathe([[0.855, 0.0], [0.88, 0.06], [0.885, 0.07]]), brushed))

  const idx = part('indices')
  const idxGeo = new THREE.BoxGeometry(0.034, 0.13, 0.03)
  idxGeo.translate(0, 0, 0.015)
  const inst = new THREE.InstancedMesh(idxGeo, satin, 13)
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3()
  let n = 0
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    const offs = i === 0 ? [-0.028, 0.028] : [0]
    for (const o of offs) {
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -a)
      pos.set(Math.sin(a) * 0.69 + Math.cos(a) * o, Math.cos(a) * 0.69 - Math.sin(a) * o, 0)
      inst.setMatrixAt(n++, m.compose(pos, q, sc))
    }
  }
  inst.count = n
  idx.add(inst)

  // bezel: polished frame + black engraved insert + knurled grip
  const bezel = part('bezel')
  bezel.add(new THREE.Mesh(lathe([[0.99, 0.05], [1.01, 0.085], [1.0, 0.118], [0.975, 0.132], [0.962, 0.13]]), polished))
  bezel.add(new THREE.Mesh(lathe([[0.87, 0.13], [0.86, 0.134], [0.845, 0.125], [0.845, 0.075]]), polished))
  const insert = new THREE.Mesh(new THREE.RingGeometry(0.868, 0.964, SEG, 1), bezelMat)
  insert.position.z = 0.129
  bezel.add(insert)
  const knurl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.03, 0.06), polished, 96)
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a)
    pos.set(Math.cos(a) * 1.012, Math.sin(a) * 1.012, 0.09)
    knurl.setMatrixAt(i, m.compose(pos, q, sc))
  }
  bezel.add(knurl)

  // hands
  const hands = part('hands')
  const hour = new THREE.Mesh(handShape(0.42, 0.042, 0.08), satin)
  const minute = new THREE.Mesh(handShape(0.64, 0.032, 0.1), satin)
  const secGeo = new THREE.BoxGeometry(0.008, 0.92, 0.006); secGeo.translate(0, 0.3, 0)
  const second = new THREE.Mesh(secGeo, mat({ color: 0xffffff, metalness: 0.6, roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.25 }))
  const tip = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), second.material); tip.position.set(0, -0.11, 0.004); second.add(tip)
  hour.position.z = 0.03; minute.position.z = 0.05; second.position.z = 0.075
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.04, 48).rotateX(Math.PI / 2), polished)
  cap.position.z = 0.085
  hands.add(hour, minute, second, cap)
  // sub-dial hands
  const subHands = [[-0.42, 0], [0.42, 0], [0, -0.42]].map(([x, y]) => {
    const g = new THREE.BoxGeometry(0.01, 0.16, 0.006); g.translate(0, 0.06, 0)
    const h = new THREE.Mesh(g, satin); h.position.set(x * 0.86, y * 0.86, 0.02)
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 24).rotateX(Math.PI / 2), polished)
    c.position.set(x * 0.86, y * 0.86, 0.022)
    hands.add(h, c); return h
  })

  // crown, stem, bow and the two pushers
  const crown = part('crown')
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 40), brushed); stem.position.y = 1.08
  const knob = new THREE.Mesh(flutedCylinder(0.115, 0.13, 30, 0.07), polished); knob.position.y = 1.19
  const knobTop = new THREE.Mesh(new THREE.SphereGeometry(0.1, 40, 16, 0, TAU, 0, Math.PI / 2), polished); knobTop.position.y = 1.255; knobTop.scale.y = 0.25
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.034, 28, 120), polished); bow.position.y = 1.46
  crown.add(stem, knob, knobTop, bow)
  const pushers = part('pushers')
  for (const s of [-1, 1]) {
    const a = Math.PI / 2 + s * 0.72
    const g = new THREE.Group(); g.rotation.z = a - Math.PI / 2
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 32), brushed); p1.position.y = 1.07
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 40), polished); p2.position.y = 1.13
    g.add(p1, p2); pushers.add(g)
  }

  // domed sapphire
  const glass = part('glass')
  const Rg = 2.4, th = Math.asin(0.87 / Rg)
  const dome = new THREE.SphereGeometry(Rg, lite ? 64 : 96, lite ? 8 : 12, 0, TAU, 0, th)
  dome.rotateX(Math.PI / 2); dome.translate(0, 0, 0.13 - Rg * Math.cos(th))
  glass.add(new THREE.Mesh(dome, glassMat))

  /* exploded offsets: where each part waits before it flies in */
  const EXPLODE = {
    back:    { p: [0, -0.6, -2.6], r: [0.9, 0, 0.4] },
    case:    { p: [0, 0, -1.2], r: [0.3, 0, -0.6] },
    dial:    { p: [-0.4, 0.3, 1.4], r: [0, 0, -1.6] },
    indices: { p: [0, 0, 2.4], r: [0, 0, 2.4] },
    bezel:   { p: [0, 1.1, 1.0], r: [-0.9, 0, 0.5] },
    hands:   { p: [1.4, -0.9, 2.2], r: [0, 0, 3.0] },
    crown:   { p: [0, 1.6, 0.4], r: [0, 1.6, 0] },
    pushers: { p: [0, 1.2, -0.4], r: [0, 0, 0.6] },
    glass:   { p: [-1.6, 0.4, 3.2], r: [0.4, 0.6, 0] },
  }

  /** k: 0 = in place, 1 = fully exploded. Per-part map or one number. */
  const setAssembly = (k) => {
    for (const name in EXPLODE) {
      const v = typeof k === 'number' ? k : (k[name] ?? 0)
      const e = EXPLODE[name], g = parts[name]
      g.position.set(e.p[0] * v, e.p[1] * v, e.p[2] * v)
      g.rotation.set(e.r[0] * v, e.r[1] * v, e.r[2] * v)
      g.visible = v < 0.999
    }
  }

  /** time in seconds of a 12-hour day; sweeps the hands */
  const setTime = (t, chrono = t) => {
    hour.rotation.z = -((t / 43200) % 1) * TAU
    minute.rotation.z = -((t / 3600) % 1) * TAU
    second.rotation.z = -((t / 60) % 1) * TAU
    subHands[0].rotation.z = -((chrono / 1800) % 1) * TAU
    subHands[1].rotation.z = -((chrono / 30) % 1) * TAU
    subHands[2].rotation.z = -((chrono / 10800) % 1) * TAU
  }
  setTime(10 * 3600 + 10 * 60 + 30)

  const dispose = () => root.traverse(o => {
    o.geometry?.dispose()
    if (o.material) { o.material.map?.dispose(); o.material.dispose() }
  })

  return { root, parts, setAssembly, setTime, dispose }
}

/* ── silver dust ─────────────────────────────────────────────────── */

export function makeDust(count = 1400, spread = 6) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const r = spread * Math.cbrt(Math.random()), th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1)
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th); pos[i * 3 + 2] = r * Math.cos(ph)
    seed[i] = Math.random()
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPull: { value: 0 }, uAlpha: { value: 1 }, uPx: { value: 1 } },
    vertexShader: `
      attribute float seed; uniform float uTime, uPull, uPx; varying float vA;
      void main(){
        vec3 p = position;
        float a = uTime * (0.08 + seed * 0.2) + seed * 6.28;
        p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
        p.y += sin(uTime * 0.6 + seed * 20.0) * 0.15;
        p = mix(p, normalize(p) * (1.25 + seed * 0.35), uPull);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (1.0 + seed * 3.0) * (6.0 / -mv.z);
        vA = 0.35 + 0.65 * fract(seed * 7.13);
      }`,
    fragmentShader: `
      uniform float uAlpha; varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(0.92, 0.94, 1.0) * a * vA * uAlpha, a * vA * uAlpha);
      }`,
  })
  const points = new THREE.Points(geo, mat)
  return { points, mat, dispose: () => { geo.dispose(); mat.dispose() } }
}

/*
 * The page's studio backdrop as a screen-aligned quad, so the intro sits in
 * the same room the page does: two light shafts from above (same apex, tilt
 * and width as StudioBackdrop), a soft pool of light below, vignette, grain.
 * Attach it to the camera; call fit() after the camera changes.
 */
export function makeStudioBackdrop(camera) {
  const mat = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { uTime: { value: 0 }, uAspect: { value: 1 }, uLight: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uTime, uAspect, uLight;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float beam(vec2 p, vec2 apex, float tilt, float halfW){
        vec2 d = p - apex;
        float ang = degrees(atan(d.x, -d.y)) + tilt;
        float e = max(0.0, 1.0 - abs(ang) / halfW);
        float fall = clamp(1.0 - (apex.y - p.y) / 1.25, 0.0, 1.0);
        return e * e * (0.35 + 0.65 * fall);
      }
      void main(){
        vec2 p = vec2(vUv.x * uAspect, vUv.y);
        float sway = sin(uTime * 0.12) * 1.5;
        float L = beam(p, vec2(0.24 * uAspect, 1.16), 14.0 + sway, 7.0)
                + 0.7 * beam(p, vec2(0.70 * uAspect, 1.24), -10.0 - sway, 5.0);
        // haze along the shafts, brightest high up
        vec3 col = vec3(0.0016, 0.0016, 0.002);  // linear: these look like the page's sRGB values after encoding
        col += vec3(0.82, 0.85, 0.92) * L * 0.02 * smoothstep(-0.1, 0.9, vUv.y) * uLight;
        // pools of light where the shafts land, and a faint glow from above
        col += vec3(0.75, 0.78, 0.86) * 0.007 * exp(-pow(length((vUv - vec2(0.24, 0.06)) * vec2(uAspect, 2.2)) * 2.2, 2.0)) * uLight;
        col += vec3(0.75, 0.78, 0.86) * 0.005 * exp(-pow(length((vUv - vec2(0.7, 0.03)) * vec2(uAspect, 2.2)) * 2.4, 2.0)) * uLight;
        col += vec3(0.45, 0.47, 0.54) * 0.008 * exp(-pow(length((vUv - vec2(0.5, 1.1)) * vec2(1.0, 1.6)) * 1.6, 2.0));
        // vignette and film grain
        col *= 1.0 - 0.6 * pow(length((vUv - vec2(0.5, 0.55)) * vec2(1.0, 1.15)), 2.4);
        col += (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 100.0) - 0.5) * 0.004;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }`,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
  quad.renderOrder = -10
  quad.frustumCulled = false
  const DIST = 40
  quad.position.z = -DIST
  camera.add(quad)
  const fit = () => {
    const hgt = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    quad.scale.set(hgt * camera.aspect, hgt, 1)
    mat.uniforms.uAspect.value = camera.aspect
  }
  fit()
  return { quad, mat, fit, dispose: () => { camera.remove(quad); quad.geometry.dispose(); mat.dispose() } }
}

export function webglOK() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch { return false }
}

export { THREE }
