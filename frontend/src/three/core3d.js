import { THREE } from './watch3d'

/*
 * "The core": the scroll section's 3D piece.
 *   resume pages float in and fold into a glowing core,
 *   four chrome rings (the four rounds) fly in and tumble around it like a gyroscope,
 *   then they settle flat into a concentric dial and a bright score arc sweeps round.
 * Driven by a single progress value 0→1 (setProgress) plus time for the idle motion.
 */

const TAU = Math.PI * 2
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t
const span = (p, a, b) => smooth((p - a) / (b - a))

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

// a dark glass "resume" page: a header block and lines of text
function pageTexture(seed) {
  return canvasTex(512, 680, (g, W, H) => {
    const bg = g.createLinearGradient(0, 0, W, H)
    bg.addColorStop(0, '#2a2c33'); bg.addColorStop(1, '#121318')
    g.fillStyle = bg; g.fillRect(0, 0, W, H)
    g.strokeStyle = 'rgba(230,233,242,0.55)'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4)
    g.fillStyle = 'rgba(236,239,246,0.92)'
    g.beginPath(); g.arc(78, 84, 36, 0, TAU); g.fill()
    g.fillRect(132, 60, 230, 22); g.fillStyle = 'rgba(200,204,214,0.55)'; g.fillRect(132, 96, 160, 14)
    let y = 168
    for (let b = 0; b < 4; b++) {
      g.fillStyle = 'rgba(236,239,246,0.85)'; g.fillRect(40, y, 120 + ((seed * 31 + b * 17) % 60), 14); y += 34
      for (let l = 0; l < 4; l++) {
        g.fillStyle = 'rgba(190,195,206,0.38)'
        g.fillRect(40, y, W - 80 - ((seed * 13 + l * 41 + b * 7) % 140), 9); y += 22
      }
      y += 18
    }
  })
}

// soft round glow for the core (additive sprite)
function glowTexture() {
  return canvasTex(256, 256, (g, W) => {
    const r = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(225,232,255,0.55)')
    r.addColorStop(0.5, 'rgba(160,175,220,0.12)'); r.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = r; g.fillRect(0, 0, W, W)
  })
}

class Arc extends THREE.Curve {
  constructor(r) { super(); this.r = r }
  getPoint(t, out = new THREE.Vector3()) {
    const a = Math.PI / 2 - t * TAU  // start at 12 o'clock, run clockwise
    return out.set(Math.cos(a) * this.r, Math.sin(a) * this.r, 0)
  }
}

export function buildCore({ lite = false } = {}) {
  const root = new THREE.Group()
  const disposables = []
  const own = (x) => { disposables.push(x); return x }

  const chrome = own(new THREE.MeshPhysicalMaterial({ color: 0xe9ecf3, metalness: 1, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.12 }))
  const satin = own(new THREE.MeshPhysicalMaterial({ color: 0x9ea3b0, metalness: 1, roughness: 0.38 }))

  /* core: a chrome sphere inside a faceted glass shell, lit from within */
  const core = new THREE.Group(); root.add(core)
  const coreBall = new THREE.Mesh(own(new THREE.SphereGeometry(0.34, 64, 32)), own(new THREE.MeshPhysicalMaterial({
    color: 0x1b1d24, metalness: 0.9, roughness: 0.22, emissive: new THREE.Color(0xdfe6ff), emissiveIntensity: 0,
  })))
  core.add(coreBall)
  const shell = new THREE.Mesh(own(new THREE.IcosahedronGeometry(0.5, 1)), own(new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.18, flatShading: true, side: THREE.DoubleSide, depthWrite: false,
  })))
  core.add(shell)
  const shellEdges = new THREE.LineSegments(own(new THREE.EdgesGeometry(shell.geometry)), own(new THREE.LineBasicMaterial({ color: 0xdfe3ee, transparent: true, opacity: 0.35 })))
  core.add(shellEdges)
  const glow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: own(glowTexture()), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })))
  glow.scale.setScalar(2.4); core.add(glow)

  /* resume pages */
  const PAGES = lite ? 4 : 5
  const pageGeo = own(new THREE.PlaneGeometry(0.78, 1.03))
  const pages = []
  for (let i = 0; i < PAGES; i++) {
    const mat = own(new THREE.MeshPhysicalMaterial({ map: own(pageTexture(i + 1)), metalness: 0.35, roughness: 0.32, clearcoat: 1, side: THREE.DoubleSide, transparent: true }))
    const m = new THREE.Mesh(pageGeo, mat)
    const from = new THREE.Vector3(-1.9 + i * 0.5, 0.95 - i * 0.32 + (i % 2) * 0.18, 0.35 - i * 0.22)
    pages.push({ m, mat, from, ry: 0.55 - i * 0.12, rz: -0.18 + i * 0.09, delay: i * 0.035 })
    root.add(m)
  }

  /* four rings, one per round; each carries a bead that orbits like a timer */
  const RINGS = [
    { r: 0.92, tilt: [1.25, 0.2, 0], spin: [0.0, 1.0, 0.3], from: [-5, 2.5, -3] },
    { r: 1.14, tilt: [0.35, 1.2, 0.4], spin: [1.0, 0.2, 0.0], from: [5, -2, -2] },
    { r: 1.36, tilt: [-0.9, 0.5, 1.1], spin: [0.3, 0.0, 1.0], from: [-3, -4, 2] },
    { r: 1.58, tilt: [0.6, -1.0, -0.5], spin: [0.6, 0.6, 0.2], from: [3, 4.5, 1] },
  ]
  const beadGeo = own(new THREE.SphereGeometry(0.055, 24, 12))
  const beadMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6ebff, emissiveIntensity: 1.6, metalness: 0, roughness: 0.4 }))
  const rings = RINGS.map((d, i) => {
    const g = new THREE.Group()
    const ring = new THREE.Mesh(own(new THREE.TorusGeometry(d.r, i % 2 ? 0.028 : 0.04, 24, lite ? 140 : 220)), i % 2 ? satin : chrome)
    g.add(ring)
    // fine graduation dots around each ring
    const ticks = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.012, 0.05, 0.012)), chrome, 60)
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1)
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * TAU
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2)
      s.set(1, k % 5 === 0 ? 1.8 : 1, 1)
      mm.compose(new THREE.Vector3(Math.cos(a) * (d.r + 0.085), Math.sin(a) * (d.r + 0.085), 0), q, s)
      ticks.setMatrixAt(k, mm)
    }
    g.add(ticks)
    const bead = new THREE.Mesh(beadGeo, beadMat); g.add(bead)
    root.add(g)
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(...d.tilt))
    const axis = new THREE.Vector3(...d.spin).normalize()
    return { g, bead, d, tilt, axis, from: new THREE.Vector3(...d.from), win: [0.28 + i * 0.075, 0.28 + i * 0.075 + 0.18] }
  })

  /* the score arc that sweeps round the outside once everything lines up */
  const arcGeo = own(new THREE.TubeGeometry(new Arc(1.82), 256, 0.03, 12, false))
  const arcMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2f5ff, emissiveIntensity: 1.8, roughness: 0.3 }))
  const arc = new THREE.Mesh(arcGeo, arcMat)
  const arcTip = new THREE.Mesh(beadGeo, beadMat); arcTip.scale.setScalar(1.5)
  root.add(arc, arcTip)
  const arcIdx = arcGeo.index.count
  const arcCurve = new Arc(1.82)

  const qTmp = new THREE.Quaternion(), qSpin = new THREE.Quaternion(), ID = new THREE.Quaternion()
  const SCORE = 0.82

  function update(p, time) {
    const t = time / 1000

    // pages drift in front, then fold into the core
    for (const pg of pages) {
      const k = span(p, 0.1 + pg.delay, 0.3 + pg.delay)
      const bob = Math.sin(t * 0.9 + pg.delay * 40) * 0.04 * (1 - k)
      pg.m.position.set(lerp(pg.from.x, 0, k), lerp(pg.from.y, 0, k) + bob, lerp(pg.from.z, 0, k))
      pg.m.rotation.set(lerp(-0.12, Math.PI * 0.5, k), lerp(pg.ry, pg.ry + Math.PI * 1.5, k), lerp(pg.rz, 0, k))
      pg.m.scale.setScalar(lerp(1, 0.05, Math.pow(k, 1.4)))
      pg.mat.opacity = 1 - span(p, 0.25 + pg.delay, 0.31 + pg.delay)
      pg.m.visible = pg.mat.opacity > 0.01
    }

    // the core swells as the pages land, then lights up at the end
    const fed = span(p, 0.14, 0.38)
    const lit = span(p, 0.78, 0.95)
    core.scale.setScalar(lerp(0.35, 1, fed) * (1 + 0.03 * Math.sin(t * 2.2) * fed))
    coreBall.material.emissiveIntensity = 0.15 * fed + 1.6 * lit
    shell.rotation.set(t * 0.21, t * 0.33, 0)
    shellEdges.rotation.copy(shell.rotation)
    glow.material.opacity = 0.25 * fed + 0.75 * lit

    // rings fly in tumbling, then flatten into a dial facing you
    const align = span(p, 0.64, 0.84)
    rings.forEach((rg, i) => {
      const k = span(p, rg.win[0], rg.win[1])
      rg.g.visible = k > 0.001
      rg.g.position.copy(rg.from).multiplyScalar(1 - k)
      rg.g.scale.setScalar(lerp(0.4, 1, k))
      qSpin.setFromAxisAngle(rg.axis, t * (0.35 + i * 0.12) + (1 - k) * 3)
      qTmp.copy(rg.tilt).multiply(qSpin)
      rg.g.quaternion.slerpQuaternions(qTmp, ID, align)
      // each bead runs round its ring like a section timer
      const a = t * (0.6 + i * 0.25) + i * 1.7
      rg.bead.position.set(Math.cos(a) * rg.d.r, Math.sin(a) * rg.d.r, 0)
    })

    // score arc
    const sweep = span(p, 0.82, 0.96) * SCORE
    const seg = Math.floor(sweep * 256)
    arc.visible = seg > 0
    arc.geometry.setDrawRange(0, Math.floor((seg / 256) * arcIdx / 6) * 6)
    arcTip.visible = seg > 0
    arcCurve.getPoint(sweep, arcTip.position)
  }

  function dispose() {
    disposables.forEach(d => d.dispose?.())
  }

  return { root, update, dispose }
}
