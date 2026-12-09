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
  const pin = (n, i) => [cx - (n.side === 'L' ? 1 : -1) * (CHIP / 2), CY - 30 + (i % 3) * 30]
  return { cx, nodes, trace, legs, pin }
}

const EASE = '0.55 0 0.45 1;0 0 1 1'  // launch, cruise, settle into the pin

/*
 * One LED: a hot white core with a two-layer bloom rides the path, a lit
 * tail fades behind it and a wide soft spill lights the groove around it.
 * When it reaches the chip a spark flashes on the pin.
 */
function Led({ d, delay, pin, dur = CYCLE, run = RUN, tail = TAIL }) {
  const begin = `${delay}s`
  const D = `${dur}s`
  const kt = `0;${run};1`
  const fade = `0;0.03;${run - 0.02};${run};1`
  const dash = (len, cls) => (
    <path d={d} pathLength="100" className={cls} strokeDasharray={`${len} 300`} strokeDashoffset={len}>
      <animate attributeName="stroke-dashoffset" values={`${len};${len - 100};${len - 100}`} keyTimes={kt}
        calcMode="spline" keySplines={EASE} dur={D} begin={begin} repeatCount="indefinite" />
      <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={fade} dur={D} begin={begin} repeatCount="indefinite" />
    </path>
  )
  return (
    <g>
      {dash(tail * 1.6, 'led-spill')}
      {dash(tail, 'led-tail-glow')}
      {dash(tail * 0.55, 'led-tail')}
      <g opacity="0">
        <circle r="20" fill="url(#ledBloom)" />
        <circle r="7" fill="url(#ledHalo)" />
        <circle r="2.6" fill="#FFFFFF" />
        <animateMotion path={d} keyPoints="0;1;1" keyTimes={kt} calcMode="spline" keySplines={EASE}
          dur={D} begin={begin} repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={fade} dur={D} begin={begin} repeatCount="indefinite" />
      </g>
      {pin && (
        <g transform={`translate(${pin[0]} ${pin[1]})`} opacity="0">
          <circle r="16" fill="url(#ledBloom)" />
          <circle r="3.2" fill="#FFFFFF" />
          <animate attributeName="opacity" values="0;0;1;0;0" keyTimes={`0;${run - 0.005};${run};${run + 0.1};1`}
            dur={D} begin={begin} repeatCount="indefinite" />
        </g>
      )}
    </g>
  )
}

/*
 * The interviewer chip: a bevelled package with metal pins, a light that
 * orbits the frame, and a silicon die showing the brand eclipse, a dark planet
 * whose rim catches the light, which brightens as LEDs arrive.
 */
function Chip({ cx, legs }) {
  const h = CHIP / 2
  const x0 = cx - h
  const y0 = CY - h
  const die = 76
  const dx = cx - die / 2
  const dy = CY - die / 2
  const pulse = `${CYCLE / 6}s`
  const arrive = `${RUN * CYCLE}s`
  const sidePins = [CY - 30, CY, CY + 30]
  const orbit = 10
  return (
    <g>
      <defs>
        <linearGradient id="pkgFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1E1F25" />
          <stop offset="1" stopColor="#09090B" />
        </linearGradient>
        <linearGradient id="pinMetal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F4F4F7" />
          <stop offset="0.5" stopColor="#8A8B93" />
          <stop offset="1" stopColor="#D6D7DC" />
        </linearGradient>
        <linearGradient id="pinMetalV" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#F4F4F7" />
          <stop offset="0.5" stopColor="#8A8B93" />
          <stop offset="1" stopColor="#D6D7DC" />
        </linearGradient>
        <radialGradient id="dieFill" cx="0.5" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#17181D" />
          <stop offset="1" stopColor="#050506" />
        </radialGradient>
        <pattern id="dieGrid" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M 6 0 H 0 V 6" fill="none" stroke="#FFFFFF" strokeOpacity="0.05" strokeWidth="0.6" />
        </pattern>
        <radialGradient id="corona" cx="0.5" cy="0.62" r="0.5">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.75" />
          <stop offset="0.35" stopColor="#E6E9F5" stopOpacity="0.28" />
          <stop offset="1" stopColor="#E6E9F5" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="planet" cx="0.5" cy="0.15" r="0.9">
          <stop offset="0" stopColor="#14151A" />
          <stop offset="0.4" stopColor="#030304" />
        </radialGradient>
        <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.22" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="0.42" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="dieSheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.10" />
          <stop offset="0.45" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <clipPath id="dieClip">
          <rect x={dx} y={dy} width={die} height={die} rx="16" />
        </clipPath>
      </defs>

      {/* ambient glow, nudged brighter by each arrival */}
      <circle cx={cx} cy={CY} r="130" fill="url(#chipGlow)" opacity="0.85">
        <animate attributeName="opacity" values="0.85;1;0.85" keyTimes="0;0.15;1" dur={pulse} begin={arrive} repeatCount="indefinite" />
      </circle>

      {/* ring that ripples out from the package */}
      <g transform={`translate(${cx} ${CY})`}>
        <rect x={-h} y={-h} width={CHIP} height={CHIP} rx="26" fill="none" stroke="#ECEEF6" strokeWidth="1" opacity="0">
          <animateTransform attributeName="transform" type="scale" values="1;1.55" dur="2.4s" begin={arrive} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.45;0" dur="2.4s" begin={arrive} repeatCount="indefinite" />
          <animate attributeName="stroke-width" values="1.5;0.4" dur="2.4s" begin={arrive} repeatCount="indefinite" />
        </rect>
      </g>

      {/* pins */}
      <g>
        {sidePins.map(y => (
          <g key={y}>
            <rect x={x0 - 7} y={y - 2.5} width="10" height="5" rx="1.2" fill="url(#pinMetal)" />
            <rect x={x0 + CHIP - 3} y={y - 2.5} width="10" height="5" rx="1.2" fill="url(#pinMetal)" />
          </g>
        ))}
        {legs.map(d => (
          <g key={d}>
            <rect x={cx + d - 2.5} y={y0 + CHIP - 3} width="5" height="10" rx="1.2" fill="url(#pinMetalV)" />
            <rect x={cx + d - 2.5} y={y0 - 7} width="5" height="10" rx="1.2" fill="url(#pinMetalV)" />
          </g>
        ))}
      </g>

      {/* package */}
      <rect x={x0} y={y0} width={CHIP} height={CHIP} rx="24" fill="url(#pkgFill)" stroke="url(#chipEdge)" strokeWidth="1.5" />
      <rect x={x0 + 2} y={y0 + 2} width={CHIP - 4} height={CHIP - 4} rx="22" fill="none" stroke="#FFFFFF" strokeOpacity="0.07" />
      <circle cx={x0 + 12} cy={y0 + 12} r="2.2" fill="#2E3037" stroke="#4A4C55" strokeWidth="0.6" />

      {/* light orbiting the frame */}
      <rect x={x0 - orbit} y={y0 - orbit} width={CHIP + orbit * 2} height={CHIP + orbit * 2} rx="32"
        fill="none" stroke="#FFFFFF" strokeOpacity="0.06" strokeWidth="1" />
      {[['#E8ECFF', 5, 'url(#ledBlur)', 0.9], ['#FFFFFF', 1.6, undefined, 1]].map(([c, w, f, o]) => (
        <rect key={w} x={x0 - orbit} y={y0 - orbit} width={CHIP + orbit * 2} height={CHIP + orbit * 2} rx="32"
          pathLength="100" fill="none" stroke={c} strokeWidth={w} strokeOpacity={o} filter={f}
          strokeLinecap="round" strokeDasharray="12 88">
          <animate attributeName="stroke-dashoffset" values="100;0" dur="5s" repeatCount="indefinite" />
        </rect>
      ))}

      {/* die */}
      <rect x={dx} y={dy} width={die} height={die} rx="16" fill="url(#dieFill)" stroke="#2C2E35" />
      <g clipPath="url(#dieClip)">
        <rect x={dx} y={dy} width={die} height={die} fill="url(#dieGrid)" />
        {/* corona rising behind the planet */}
        <ellipse cx={cx} cy={CY + 8} rx="44" ry="34" fill="url(#corona)">
          <animate attributeName="opacity" values="0.8;1;0.8" keyTimes="0;0.15;1" dur={pulse} begin={arrive} repeatCount="indefinite" />
        </ellipse>
        {/* planet and its lit rim */}
        <circle cx={cx} cy={CY + 40} r="32" fill="url(#planet)" />
        <circle cx={cx} cy={CY + 40} r="32" fill="none" stroke="url(#rim)" strokeWidth="5" filter="url(#soft)" opacity="0.9">
          <animate attributeName="opacity" values="0.7;1;0.7" keyTimes="0;0.15;1" dur={pulse} begin={arrive} repeatCount="indefinite" />
        </circle>
        <circle cx={cx} cy={CY + 40} r="32" fill="none" stroke="url(#rim)" strokeWidth="1.6" />
        {/* horizon flare */}
        <ellipse cx={cx} cy={CY + 8.2} rx="20" ry="1.1" fill="#FFFFFF" opacity="0.9" filter="url(#ledBlur)" />
        <ellipse cx={cx} cy={CY + 8.2} rx="6" ry="0.9" fill="#FFFFFF" />
        {/* glass sheen over the die */}
        <rect x={dx} y={dy} width={die} height={die} fill="url(#dieSheen)" />
      </g>
      <rect x={dx + 1} y={dy + 1} width={die - 2} height={die - 2} rx="15" fill="none" stroke="#FFFFFF" strokeOpacity="0.06" />
    </g>
  )
}

export default function Circuit() {
  const ref = useRef(null)
  const [W, setW] = useState(MIN_W)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const svgRef = useRef(null)
  // SVG animations run on the svg's own clock; offset the tile flashes so
  // each tile lights exactly when its LED launches.
  const [t0, setT0] = useState(0)
  useLayoutEffect(() => { setT0(svgRef.current?.getCurrentTime?.() || 0) }, [])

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

  const { cx, nodes, trace, legs, pin } = layout(W)

  // map drawing units → stage pixels (matches preserveAspectRatio="xMidYMid meet")
  const s = box.width ? Math.min(box.width / W, box.height / H) : 0
  const ox = (box.width - W * s) / 2
  const oy = (box.height - H * s) / 2

  return (
    <div ref={ref} className="circuit-stage" aria-hidden="true">
      <svg ref={svgRef} className="circuit-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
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
          <radialGradient id="ledBloom" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#F4F6FF" stopOpacity="0.45" />
            <stop offset="0.4" stopColor="#E8ECFF" stopOpacity="0.12" />
            <stop offset="1" stopColor="#E8ECFF" stopOpacity="0" />
          </radialGradient>
          <filter id="ledSpill" x="-10%" y="-200%" width="120%" height="500%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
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
        <g fill="none" strokeLinecap="round" className="leds">
          {nodes.map((n, i) => (
            <Led key={n.label} d={trace(n, i)} pin={pin(n, i)} delay={i * 0.6} />
          ))}
          {legs.map((d, i) => (
            <Led key={d} d={d} delay={RUN * CYCLE + i * 0.35} run={0.42} tail={34} />
          ))}
        </g>
        <g fill="none" stroke="url(#legFade)" strokeWidth="1.5">
          {legs.map(d => <path key={d} d={d} />)}
        </g>

        <Chip cx={cx} legs={[-36, -12, 12, 36]} />
      </svg>

      {/* liquid-glass subject tiles */}
      {s > 0 && nodes.map((n, i) => {
        const w = nodeWidth(n.label)
        return (
          <div
            key={n.label}
            className="glass-tile is-live"
            style={{
              left: ox + (n.x - w / 2) * s,
              top: oy + (n.y - TILE_H / 2) * s,
              width: w * s,
              height: TILE_H * s,
              fontSize: 21 * s,
              borderRadius: 16 * s,
              '--tile-delay': `${(i * 0.6 - t0).toFixed(3)}s`,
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
