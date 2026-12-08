import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from '../context/MotionPref'

/*
 * Small SVG charts for the dashboards. No library: they need the reel's
 * hatched highlight bar, a bezel-style ring and crisp hover tooltips.
 * Entrances are CSS (scaleY / dash-offset / opacity) so they run on the
 * compositor at the display's refresh rate, and switch off with reduced motion.
 */

// distinct hues that hold up on the near-black base; green/red stay reserved for pass/fail
export const SERIES = ['#6EA8FE', '#F5B94F', '#B392F0', '#3DD6C6', '#F27BB5', '#FF9466']
export const ACCENT = SERIES[0]
export const WARN = '#F5B94F'
/** Colour for a 0–100 score against the pass mark: red, amber, then green. */
export const scoreColor = (v, pass = 60) => (v == null ? '#6E6E78' : v >= pass ? '#5BD38A' : v >= pass * 0.6 ? '#F5B94F' : '#FF7A6E')
/** A hue along red → amber → green for a share 0–1 (used by the readiness bezel). */
const rampColor = (k) => `hsl(${Math.round(4 + k * 138)}, 82%, ${Math.round(64 - k * 6)}%)`
export const OK = '#5BD38A'
export const ERR = '#FF7A6E'

/** Width of an element, kept current with a ResizeObserver. */
export function useWidth(initial = 600) {
  const ref = useRef(null)
  const [w, setW] = useState(initial)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth || initial)
    const ro = new ResizeObserver(([e]) => setW(Math.max(120, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [initial])
  return [ref, w]
}

const niceMax = (v) => {
  if (!v || v <= 0) return 10
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

/**
 * Bar chart. data: [{ label, value, tip? }]. The highlighted bar (default: the
 * largest) is hatched silver; hovering any bar shows its tooltip.
 */
export function Bars({ data, height = 220, highlight, palette = false, format = (v) => v, yTicks = 4, onBar, maxLabels = 14, ariaLabel }) {
  const [ref, w] = useWidth()
  const [hov, setHov] = useState(null)
  const hid = 'h' + useId().replace(/:/g, '')
  const padL = 40, padB = 26, padT = 10
  const vmax = Math.max(0, ...data.map(d => d.value || 0))
  const tickStep = niceMax(Math.max(vmax, 1) / yTicks)
  const nTicks = Math.max(1, Math.ceil(Math.max(vmax, 1) / tickStep))
  const max = tickStep * nTicks
  const innerW = Math.max(40, w - padL)
  const innerH = height - padB - padT
  const n = Math.max(1, data.length)
  const slot = innerW / n
  const bw = Math.max(3, Math.min(46, slot * 0.58))
  const hi = highlight ?? data.reduce((b, d, i) => ((d.value || 0) > (data[b]?.value || 0) ? i : b), 0)
  const every = Math.ceil(n / Math.max(2, Math.min(maxLabels, Math.floor(innerW / 54))))
  const step = Math.min(30, 300 / n)

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHov(null)}>
      <svg width={w} height={height} role="img" aria-label={ariaLabel}>
        <pattern id={hid} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill="#9CC3FF" />
          <line x1="0" y1="0" x2="0" y2="7" stroke="#4F7FD0" strokeWidth="3" />
        </pattern>
        {Array.from({ length: nTicks + 1 }).map((_, i) => {
          const v = tickStep * i
          const y = padT + innerH - (v / max) * innerH
          return (
            <g key={i}>
              <line className="grid" x1={padL} x2={w} y1={y} y2={y} strokeDasharray={i ? '3 5' : undefined} />
              <text className="ax" x={padL - 10} y={y + 4} textAnchor="end">{format(Math.round(v * 10) / 10)}</text>
            </g>
          )
        })}
        {data.map((d, i) => {
          const v = d.value || 0
          const h = Math.max(v > 0 ? 3 : 0, (v / max) * innerH)
          const x = padL + slot * i + (slot - bw) / 2
          const y = padT + innerH - h
          const col = d.color || (palette ? SERIES[i % SERIES.length] : null)
          const fill = col ? col : i === hi ? `url(#${hid})` : undefined
          return (
            <g key={d.label + i}>
              <rect
                className={'bar grow' + (i === hi ? ' hot' : '') + (hov === i ? ' hov' : '')}
                style={{ animationDelay: `calc(var(--d, 0ms) + ${120 + i * step}ms)`, fill, fillOpacity: col ? (i === hi || hov === i ? 1 : 0.72) : undefined }}
                x={x} y={y} width={bw} height={h} rx={Math.min(8, bw / 3)}
              />
              {/* full-height hit area so short bars are easy to hover */}
              <rect
                x={padL + slot * i} y={padT} width={slot} height={innerH} fill="transparent"
                onMouseEnter={() => setHov(i)} onClick={onBar ? () => onBar(d, i) : undefined}
                style={{ cursor: onBar ? 'pointer' : 'default' }}
              />
              {((i % every === 0 && Math.abs(i - hi) >= Math.max(1, every * 0.75)) || i === hi) && (
                <text className={'ax' + (i === hi ? ' on' : '')} x={x + bw / 2} y={height - 6} textAnchor="middle">{d.label}</text>
              )}
            </g>
          )
        })}
      </svg>
      {hov != null && data[hov] && (
        <div className="tip" style={{
          left: padL + slot * hov + slot / 2,
          top: padT + innerH - Math.max(3, ((data[hov].value || 0) / max) * innerH),
        }}>
          <b>{format(data[hov].value || 0)}</b>
          <span>{data[hov].tip || data[hov].label}</span>
        </div>
      )}
    </div>
  )
}

/**
 * Line/area chart over a 0–max scale. series: [{ key, label, color }].
 * Hover shows a crosshair and every series' value; click calls onPoint(row).
 */
export function Lines({ data, series, height = 240, max = 100, mark, markLabel, xLabel = (d) => d.label, onPoint, ariaLabel, area = true }) {
  const [ref, w] = useWidth()
  const [hov, setHov] = useState(null)
  const gid = 'g' + useId().replace(/:/g, '')
  const padL = 34, padB = 26, padT = 12, padR = 10
  const innerW = Math.max(40, w - padL - padR)
  const innerH = height - padB - padT
  const n = data.length
  const xAt = (i) => padL + (n <= 1 ? innerW / 2 : (innerW * i) / (n - 1))
  const yAt = (v) => padT + innerH - (Math.max(0, Math.min(max, v)) / max) * innerH

  const paths = useMemo(() => series.map(s => {
    const pts = data.map((d, i) => (d[s.key] == null ? null : [xAt(i), yAt(d[s.key])])).filter(Boolean)
    if (!pts.length) return { s, line: '', fill: '', len: 0 }
    // gentle monotone-ish curve
    let line = `M${pts[0][0]},${pts[0][1]}`
    let len = 0
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
      const cx = (x0 + x1) / 2
      line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`
      len += Math.hypot(x1 - x0, y1 - y0) * 1.1
    }
    const fill = `${line} L${pts[pts.length - 1][0]},${padT + innerH} L${pts[0][0]},${padT + innerH} Z`
    return { s, line, fill, len: Math.ceil(len) + 10, pts }
  }), [data, series, w, height, max])

  const onMove = (e) => {
    if (!n) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left
    const i = n <= 1 ? 0 : Math.round(((x - padL) / innerW) * (n - 1))
    setHov(Math.max(0, Math.min(n - 1, i)))
  }
  const every = Math.ceil(n / 8)

  return (
    <div className="chart" ref={ref}>
      <svg width={w} height={height} role="img" aria-label={ariaLabel}
        onMouseMove={onMove} onMouseLeave={() => setHov(null)}
        onClick={onPoint && hov != null ? () => onPoint(data[hov]) : undefined}
        style={{ cursor: onPoint ? 'pointer' : 'default' }}>
        <defs>
          <filter id={`${gid}glow`} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          {series.map((s, k) => (
            <linearGradient key={k} id={`${gid}${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={k === 0 ? 0.34 : 0.14} />
              <stop offset="100%" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0, 25, 50, 75, 100].filter(v => v <= max).map(v => (
          <g key={v}>
            <line className="grid" x1={padL} x2={w - padR} y1={yAt(v)} y2={yAt(v)} strokeDasharray={v ? '3 5' : undefined} />
            <text className="ax" x={padL - 8} y={yAt(v) + 4} textAnchor="end">{v}</text>
          </g>
        ))}
        {mark != null && (
          <g>
            <line x1={padL} x2={w - padR} y1={yAt(mark)} y2={yAt(mark)} stroke={OK} strokeOpacity="0.55" strokeDasharray="6 6" />
            <text className="ax" x={w - padR} y={yAt(mark) - 6} textAnchor="end" style={{ fill: OK }}>{markLabel}</text>
          </g>
        )}
        {paths.map(({ s, line, fill, len }, k) => line && (
          <g key={s.key}>
            {area && <path className="fade" d={fill} fill={`url(#${gid}${k})`} />}
            <path className="draw" d={line} fill="none" stroke={s.color} strokeWidth={k === 0 ? 2.75 : 1.75}
              strokeLinecap="round" style={{ '--len': len }} filter={k === 0 ? `url(#${gid}glow)` : undefined} />
          </g>
        ))}
        {paths.map(({ s, pts }, k) => pts && pts.length > 1 && pts.map(([x, y], i) => (
          <circle key={s.key + 'p' + i} className="fade dot" cx={x} cy={y} r={k === 0 ? 3.2 : 2.4} fill="#0a0a0c" stroke={s.color} strokeWidth="1.8"
            style={{ animationDelay: `calc(var(--d, 0ms) + ${500 + i * 40}ms)` }} />
        )))}
        {paths[0]?.pts?.length > 1 && (() => { const [x, y] = paths[0].pts[paths[0].pts.length - 1]; return (
          <g className="fade" style={{ animationDelay: 'calc(var(--d, 0ms) + 900ms)' }}>
            <circle className="pulse" cx={x} cy={y} r="5" fill={paths[0].s.color} />
            <circle cx={x} cy={y} r="4.5" fill={paths[0].s.color} stroke="#0a0a0c" strokeWidth="2" />
          </g>) })()}
        {paths[0]?.pts?.length === 1 && paths.map(({ s, pts }) => pts && pts.map(([x, y], i) => <circle key={s.key + i} cx={x} cy={y} r="4" fill={s.color} />))}
        {data.map((d, i) => (i % every === 0 || i === n - 1) && (
          <text key={i} className={'ax' + (hov === i ? ' on' : '')} x={xAt(i)} y={height - 6} textAnchor="middle">{xLabel(d, i)}</text>
        ))}
        {hov != null && (
          <g>
            <line x1={xAt(hov)} x2={xAt(hov)} y1={padT} y2={padT + innerH} stroke="#3a3a44" />
            {series.map(s => data[hov][s.key] != null && (
              <circle key={s.key} cx={xAt(hov)} cy={yAt(data[hov][s.key])} r="4.5" fill="#0a0a0c" stroke={s.color} strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {hov != null && data[hov] && (
        <div className="tip" style={{ left: Math.min(Math.max(xAt(hov), 90), w - 90), top: padT + 6, transform: 'translate(-50%, 0)' }}>
          <span>{xLabel(data[hov], hov, true)}</span>
          {series.map(s => (
            <div className="tr" key={s.key}><span>{s.label}</span><b style={{ color: s.color }}>{data[hov][s.key] == null ? '–' : Math.round(data[hov][s.key])}</b></div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Donut with a centre total. data: [{ label, value, color? }]. */
export function Donut({ data, size = 180, thickness = 22, center, sub, onPick, picked }) {
  const [hov, setHov] = useState(null)
  const total = data.reduce((a, d) => a + (d.value || 0), 0)
  const r = size / 2 - thickness / 2 - 2
  const C = 2 * Math.PI * r
  const gap = data.filter(d => d.value > 0).length > 1 ? 3 : 0
  let acc = 0
  const active = hov ?? picked
  return (
    <div className="chart" style={{ width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
        aria-label={data.map(d => `${d.label} ${d.value}`).join(', ')}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#16161a" strokeWidth={thickness} />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {total > 0 && data.map((d, i) => {
            const len = (d.value / total) * C
            const seg = (
              <circle key={d.label}
                className="sweep"
                cx={size / 2} cy={size / 2} r={r} fill="none"
                stroke={d.color || SERIES[i % SERIES.length]}
                strokeWidth={active === i ? thickness + 4 : thickness}
                strokeDasharray={`${Math.max(0, len - gap)} ${C}`}
                strokeDashoffset={-acc}
                style={{ transition: 'stroke-width 160ms cubic-bezier(.23,1,.32,1), opacity 160ms', opacity: active == null || active === i ? 1 : 0.35, cursor: onPick ? 'pointer' : 'default', animationDelay: `calc(var(--d, 0ms) + ${160 + i * 90}ms)`, '--C': C }}
                onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}
                onClick={onPick ? () => onPick(d, i) : undefined}
              />
            )
            acc += len
            return d.value > 0 ? seg : null
          })}
        </g>
      </svg>
      <div className="ring-c" style={{ pointerEvents: 'none' }}>
        <div>
          <b style={{ fontSize: size > 150 ? '1.9rem' : '1.3rem' }}>{active != null ? data[active].value : (center ?? total)}</b>
          <span>{active != null ? data[active].label : sub}</span>
        </div>
      </div>
    </div>
  )
}

/** Radar of skills 0–100: latest (silver, filled) against the average (dashed). */
export function Radar({ axes, size = 260 }) {
  const n = axes.length
  const cx = size / 2, cy = size / 2, R = size / 2 - 38
  const pt = (i, v) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2
    const r = (Math.max(0, Math.min(100, v || 0)) / 100) * R
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  }
  const poly = (key) => axes.map((a, i) => pt(i, a[key]).join(',')).join(' ')
  const [hov, setHov] = useState(null)
  return (
    <div className="chart" style={{ maxWidth: size, margin: '0 auto' }}>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={axes.map(a => `${a.skill} ${Math.round(a.latest || 0)}`).join(', ')}>
        <defs>
          <radialGradient id="rad-fill" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#6EA8FE" stopOpacity="0.05" /><stop offset="100%" stopColor="#6EA8FE" stopOpacity="0.45" />
          </radialGradient>
          <filter id="rad-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {[25, 50, 75, 100].map((v, k) => (
          <polygon key={v} fill={k % 2 ? 'rgba(255,255,255,0.015)' : 'none'} points={axes.map((_, i) => pt(i, v).join(',')).join(' ')} stroke="#24242b" />
        ))}
        {axes.map((_, i) => { const [x, y] = pt(i, 100); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#1f1f25" /> })}
        <polygon className="fade" points={poly('average')} fill="none" stroke="#B392F0" strokeDasharray="4 4" strokeWidth="1.5" />
        <polygon className="fade" points={poly('latest')} fill="url(#rad-fill)" stroke="#6EA8FE" strokeWidth="2.2" strokeLinejoin="round" filter="url(#rad-glow)" />
        {axes.map((a, i) => {
          const [x, y] = pt(i, a.latest)
          const [lx, ly] = pt(i, 122)
          return (
            <g key={a.skill} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}>
              <circle cx={x} cy={y} r={hov === i ? 5.5 : 4} fill="#0a0a0c" stroke={SERIES[i % SERIES.length]} strokeWidth="2.2" style={{ transition: 'r 140ms' }} />
              <text className={'ax' + (hov === i ? ' on' : '')} x={lx} y={ly + 4} textAnchor="middle">{a.skill}</text>
              {hov === i && <text x={x} y={y - 10} textAnchor="middle" style={{ fill: '#fff', fontSize: 12, fontWeight: 600 }}>{Math.round(a.latest || 0)}</text>}
              <circle cx={lx} cy={ly} r="22" fill="transparent" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/**
 * Readiness ring drawn as a chronograph bezel: 60 ticks, lit up to the score,
 * with the next target tick in green. Ticks light in sequence once on mount.
 */
export function Bezel({ value = 0, target, size = 220, label = 'ready' }) {
  const [shown, setShown] = useState(0)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (reduce) { setShown(value); return }
    let raf, t0
    const dur = 700
    const tick = (t) => {
      if (!t0) t0 = t
      const k = Math.min(1, (t - t0) / dur)
      setShown(value * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, reduce])
  const N = 60, c = size / 2, r1 = size / 2 - 6, r2 = size / 2 - 18, r3 = size / 2 - 24
  const lit = Math.round((shown / 100) * N)
  const tgt = target != null ? Math.round((target / 100) * N) : null
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {Array.from({ length: N }).map((_, i) => {
          const a = (i / N) * Math.PI * 2 - Math.PI / 2
          const major = i % 5 === 0
          const ri = major ? r3 : r2
          return (
            <line key={i} className={'tk' + (i < lit ? ' on' : '') + (tgt != null && i === tgt - 1 && i >= lit ? ' tg' : '')}
              style={i < lit ? { stroke: rampColor(i / (N - 1)) } : undefined}
              x1={c + r1 * Math.cos(a)} y1={c + r1 * Math.sin(a)} x2={c + ri * Math.cos(a)} y2={c + ri * Math.sin(a)}
              strokeWidth={major ? 2.5 : 1.6} />
          )
        })}
      </svg>
      <div className="ring-c">
        <div>
          <b style={{ color: rampColor(Math.min(1, shown / 100)) }}>{Math.round(shown)}</b>
          <span>{label}</span>
        </div>
      </div>
    </div>
  )
}

/** Small progress ring with a value in the middle; sweeps in once. */
export function MiniRing({ value = 0, max = 100, size = 52, stroke = 5, color = SERIES[0], children }) {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r
  const k = Math.max(0, Math.min(1, (value || 0) / max))
  return (
    <div className="mring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={stroke} />
        <circle className="sweep" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${C * k} ${C}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ '--C': C, animationDelay: 'calc(var(--d, 0ms) + 220ms)', filter: `drop-shadow(0 0 4px ${color}88)` }} />
      </svg>
      {children != null && <span>{children}</span>}
    </div>
  )
}

/** Inline trend for a round's recent scores. */
export function Spark({ values, width = 120, height = 34, color = '#6EA8FE' }) {
  const v = values.filter(x => x != null)
  if (v.length < 2) return <svg width={width} height={height} aria-hidden="true"><line x1="0" x2={width} y1={height - 2} y2={height - 2} stroke="#2a2a31" strokeDasharray="3 4" /></svg>
  const max = 100
  const pts = v.map((x, i) => [(i / (v.length - 1)) * (width - 4) + 2, height - 3 - (x / max) * (height - 6)])
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p.join(',')).join(' ')
  const last = pts[pts.length - 1]
  return (
    <svg width={width} height={height} aria-hidden="true" style={{ overflow: 'visible' }}>
      <path d={`${d} L${last[0]},${height} L${pts[0][0]},${height} Z`} fill={color} fillOpacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.8" fill={color} />
    </svg>
  )
}

/** Segmented bar with a clickable legend (like the reel's portfolio bar). */
export function SegBar({ parts, picked, onPick, format = (v) => v }) {
  const total = parts.reduce((a, p) => a + (p.value || 0), 0) || 1
  return (
    <div>
      <div className={'segbar' + (picked != null ? ' dimmed' : '')}>
        {parts.map((p, i) => (p.value > 0 || parts.length < 3) && (
          <button key={p.label} type="button" className={picked === i ? 'on' : ''}
            style={{ flexGrow: Math.max(p.value, total * 0.012), background: p.color || SERIES[i % SERIES.length] }}
            aria-label={`${p.label}: ${format(p.value)}`} aria-pressed={picked === i}
            onClick={() => onPick?.(picked === i ? null : i)} />
        ))}
      </div>
      <div className="legend" style={{ marginTop: 12 }}>
        {parts.map((p, i) => (
          <span key={p.label}><i style={{ background: p.color || SERIES[i % SERIES.length] }} />{p.label} <b>{format(p.value)}</b></span>
        ))}
      </div>
    </div>
  )
}

/** 12-week practice heatmap. days: [{ date, count }], oldest first. */
export function Heatmap({ days }) {
  const lvl = (c) => (c <= 0 ? 0 : c === 1 ? 1 : c === 2 ? 2 : 3)
  // pad the front so columns start on Monday
  const first = days[0] ? new Date(days[0].date) : new Date()
  const lead = (first.getDay() + 6) % 7
  return (
    <div className="heat" role="img" aria-label={`${days.reduce((a, d) => a + d.count, 0)} interviews in the last ${days.length} days`}>
      {Array.from({ length: lead }).map((_, i) => <i key={'p' + i} style={{ visibility: 'hidden' }} />)}
      {days.map((d, i) => <i key={d.date} data-l={lvl(d.count)} style={{ animationDelay: `calc(var(--d, 0ms) + ${Math.floor((i + lead) / 7) * 22 + 120}ms)` }} title={`${d.date}: ${d.count} interview${d.count === 1 ? '' : 's'}`} />)}
    </div>
  )
}

/** Thin progress meter, animated once with transform. */
export function Meter({ value = 0, max = 100, tone, color }) {
  const k = Math.max(0, Math.min(1, (value || 0) / max))
  return <div className={'meter' + (tone ? ' ' + tone : '')}><i style={{ transform: `scaleX(${k})`, ...(color ? { background: `linear-gradient(90deg, ${color}55, ${color})`, boxShadow: `0 0 10px ${color}66` } : null) }} /></div>
}
