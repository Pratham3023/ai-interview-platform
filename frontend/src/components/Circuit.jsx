import React, { useLayoutEffect, useRef, useState } from 'react'

/*
 * Decorative circuit: liquid-glass subject tiles on both sides feed traces
 * into a central "interviewer" chip. A white LED with a comet tail leaves
 * each tile (glowing beneath the glass first) and runs into the chip.
 *
 * The drawing is 300 units tall and as wide as the space it sits in, so on a
 * wide screen the tiles move out toward the edges (longer traces) instead of
 * the whole thing shrinking into the middle. Nothing is stretched.
 *
 * Tiles are HTML laid over the SVG so they can use a real backdrop blur —
 * the trace and LED are drawn into the tile's centre and show through it.
 */

const H = 300
const CY = 150
const CHIP = 104
const MIN_W = 1200
const TILE_H = 56
const CYCLE = 3.6        // seconds per LED loop
const RUN = 0.72         // share of the loop spent travelling
const TAIL = 16          // tail length, in pathLength units (path = 100)

// dx = distance of the tile centre from its own edge of the drawing
const LEFT = [
  { label: 'DBMS', dx: 170, y: 44 },
  { label: 'DSA',  dx: 80,  y: 150 },
  { label: 'OS',   dx: 190, y: 256 },
]
const RIGHT = [
  { label: 'Networks',      dx: 190, y: 44 },
  { label: 'Python',        dx: 90,  y: 150 },
  { label: 'System design', dx: 210, y: 256 },
]

function nodeWidth(label) {
  return Math.max(84, label.length * 12.5 + 44)
}

function layout(W) {
  const cx = W / 2
  // on wide drawings, pull the tiles in a little from the very edge
  const inset = Math.max(0, (W - MIN_W) * 0.04)
  const nodes = [
    ...LEFT.map(n => ({ ...n, side: 'L', x: n.dx + inset })),
    ...RIGHT.map(n => ({ ...n, side: 'R', x: W - n.dx - inset })),
  ]
  const trace = (n, i) => {
    const dir = n.side === 'L' ? 1 : -1
    const pinX = cx - dir * (CHIP / 2)
    const pinY = CY - 30 + (i % 3) * 30
    // start a little inside the tile so the LED is born under the glass
    const startX = n.x + dir * (nodeWidth(n.label) / 2 - 22)
    const bendX = pinX - dir * (80 + (i % 3) * 30)
    const dy = pinY - n.y
    const runX = bendX - dir * Math.abs(dy)
    return `M ${startX} ${n.y} H ${runX} L ${bendX} ${pinY} H ${pinX}`
  }
  const legs = [-36, -12, 12, 36].map(d => `M ${cx + d} ${CY + CHIP / 2} V ${H}`)
  return { cx, nodes, trace, legs }
}

function useReducedMotion() {
  const [reduce, setReduce] = useState(false)
  useLayoutEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    const on = () => setReduce(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return reduce
}

/* One LED: bright core + soft halo riding the path, with a fading tail. */
function Led({ d, delay, dur = CYCLE, run = RUN, tail = TAIL }) {
  const begin = `${delay}s`
  const kt = `0;${run};1`
  const fade = `0;0.04;${run - 0.03};${run};1`
  return (
    <g>
      {/* tail: two stacked dashes, the wide one blurred */}
      <path d={d} pathLength="100" className="led-tail-glow" strokeDasharray={`${tail} 300`} strokeDashoffset={tail}>
        <animate attributeName="stroke-dashoffset" values={`${tail};${tail - 100};${tail - 100}`} keyTimes={kt} dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={fade} dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
      </path>
      <path d={d} pathLength="100" className="led-tail" strokeDasharray={`${tail * 0.6} 300`} strokeDashoffset={tail * 0.6}>
        <animate attributeName="stroke-dashoffset" values={`${tail * 0.6};${tail * 0.6 - 100};${tail * 0.6 - 100}`} keyTimes={kt} dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={fade} dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
      </path>
      {/* head */}
      <g opacity="0">
        <circle r="9" fill="url(#ledHalo)" />
        <circle r="2.4" fill="#FFFFFF" />
        <animateMotion path={d} keyPoints="0;1;1" keyTimes={kt} calcMode="linear" dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={fade} dur={`${dur}s`} begin={begin} repeatCount="indefinite" />
      </g>
    </g>
  )
}

export default function Circuit() {
  const ref = useRef(null)
  const [W, setW] = useState(MIN_W)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const reduce = useReducedMotion()

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Measure the stage (it fills the space the hero leaves) and widen the
    // drawing to match that box's shape.
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      if (!width || !height) return
      setBox(prev => (prev.width === width && prev.height === height ? prev : { width, height }))
      const next = Math.round(Math.max(MIN_W, Math.min(H * (width / height), 3200)))
      setW(prev => (Math.abs(prev - next) > 8 ? next : prev))
    }
    measure()
    window.addEventListener('resize', measure)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => { window.removeEventListener('resize', measure); ro?.disconnect() }
  }, [])

  const { cx, nodes, trace, legs } = layout(W)

  // map drawing units → stage pixels (matches preserveAspectRatio="xMidYMid meet")
  const s = box.width ? Math.min(box.width / W, box.height / H) : 0
  const ox = (box.width - W * s) / 2
  const oy = (box.height - H * s) / 2

  return (
    <div ref={ref} className="circuit-stage" aria-hidden="true">
      <svg className="circuit-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="chipEdge" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F4F4F6" />
            <stop offset="0.5" stopColor="#2A2A30" />
            <stop offset="1" stopColor="#D4D4DA" />
          </linearGradient>
          <radialGradient id="chipGlow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#D4D4DA" stopOpacity="0.4" />
            <stop offset="1" stopColor="#D4D4DA" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ledHalo" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="0.25" stopColor="#F2F4FF" stopOpacity="0.55" />
            <stop offset="1" stopColor="#F2F4FF" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="legFade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ECECF1" stopOpacity="0.8" />
            <stop offset="1" stopColor="#ECECF1" stopOpacity="0" />
          </linearGradient>
          <filter id="ledBlur" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="2.2" />
          </filter>
        </defs>

        {/* base traces: dark groove with a faint lit edge */}
        <g fill="none" strokeLinejoin="round">
          <g stroke="#0A0A0C" strokeWidth="4">
            {nodes.map((n, i) => <path key={n.label} d={trace(n, i)} />)}
          </g>
          <g stroke="#3A3A42" strokeWidth="1.4">
            {nodes.map((n, i) => <path key={n.label} d={trace(n, i)} />)}
            {legs.map(d => <path key={d} d={d} />)}
          </g>
        </g>

        {/* travelling LEDs */}
        {reduce ? (
          <g fill="none" stroke="#ECECF1" strokeWidth="1.5" opacity="0.35">
            {nodes.map((n, i) => <path key={n.label} d={trace(n, i)} />)}
          </g>
        ) : (
          <g fill="none" strokeLinecap="round" className="leds">
            {nodes.map((n, i) => (
              <Led key={n.label} d={trace(n, i)} delay={i * 0.6} />
            ))}
            {legs.map((d, i) => (
              <Led key={d} d={d} delay={RUN * CYCLE + i * 0.35} dur={CYCLE} run={0.4} tail={30} />
            ))}
          </g>
        )}
        <g fill="none" stroke="url(#legFade)" strokeWidth="1.5">
          {legs.map(d => <path key={d} d={d} />)}
        </g>

        {/* chip */}
        <circle cx={cx} cy={CY} r="130" fill="url(#chipGlow)" />
        <rect x={cx - CHIP / 2} y={CY - CHIP / 2} width={CHIP} height={CHIP} rx="26" fill="#0B0B0D" stroke="url(#chipEdge)" strokeWidth="1.5" />
        <rect x={cx - CHIP / 2 + 10} y={CY - CHIP / 2 + 10} width={CHIP - 20} height={CHIP - 20} rx="18" fill="#050506" stroke="#24262C" />
        <clipPath id="chipClip">
          <rect x={cx - 26} y={CY - 26} width="52" height="52" rx="12" />
        </clipPath>
        <g clipPath="url(#chipClip)">
          <rect x={cx - 26} y={CY - 26} width="52" height="52" fill="#181A1F" />
          <circle cx={cx} cy={CY + 34} r="34" fill="#000000" stroke="#ECECF1" strokeWidth="3" />
        </g>
      </svg>

      {/* liquid-glass subject tiles */}
      {s > 0 && nodes.map((n, i) => {
        const w = nodeWidth(n.label)
        return (
          <div
            key={n.label}
            className={`glass-tile${reduce ? '' : ' is-live'}`}
            style={{
              left: ox + (n.x - w / 2) * s,
              top: oy + (n.y - TILE_H / 2) * s,
              width: w * s,
              height: TILE_H * s,
              fontSize: 21 * s,
              borderRadius: 16 * s,
              '--tile-delay': `${i * 0.6}s`,
              '--tile-cycle': `${CYCLE}s`,
            }}
          >
            <span>{n.label}</span>
          </div>
        )
      })}
    </div>
  )
}
