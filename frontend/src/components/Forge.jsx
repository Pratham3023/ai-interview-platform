import React, { useRef, useState } from 'react'
import { motion, useScroll, useSpring, useTransform, useMotionValueEvent } from 'framer-motion'
import CoreCanvas from './CoreCanvas'

/*
 * The scroll section. With WebGL it shows CoreCanvas: resume pages fold into a
 * glowing core, four chrome rings (the rounds) tumble in around it, then settle
 * into a dial while a score arc sweeps round. The CSS stopwatch below is only
 * the fallback without WebGL.
 *
 * Fallback: a silver stopwatch that is put together part by part as you scroll:
 * the case back, the dial and its minute track, the bezel, the round
 * markers, the hands, the crown, and finally the glass catches the light.
 * Seen from a low angle while it's in pieces, it turns to face you as it
 * comes together. With reduced motion (or narrow screens) it's shown built.
 */

// [start, end] of each part's flight, as a share of the section's scroll
const PARTS = {
  back:  [0.00, 0.16],
  dial:  [0.08, 0.26],
  ticks: [0.16, 0.34],
  bezel: [0.26, 0.46],
  marks: [0.38, 0.56],
  hands: [0.50, 0.68],
  crown: [0.60, 0.76],
  glass: [0.74, 0.90],
}

const STAGES = [
  { at: 0.0, k: '01', title: 'Started from your resume.', body: 'The skills you list are the raw material. Every round is cut to fit them.' },
  { at: 0.3, k: '02', title: 'Four rounds, one clock each.', body: 'Aptitude, role, follow-ups and code. Each has its own timer, so the pressure is real.' },
  { at: 0.6, k: '03', title: 'Finished with a straight answer.', body: 'A score, a verdict and a study plan, put together the moment you finish.' },
]

const MARKS = ['Aptitude', 'Role', 'Follow-ups', 'Code']

function usePart(p, key, from) {
  const [a, b] = PARTS[key]
  const k = useTransform(p, [a, b], [1, 0], { clamp: true })  // 1 = exploded, 0 = in place
  const transform = useTransform(k, v =>
    `translate3d(${from.x * v}px, ${from.y * v}px, ${from.z * v}px) rotateX(${(from.rx || 0) * v}deg) rotateZ(${(from.rz || 0) * v}deg) scale(${1 + (from.s || 0) * v})`)
  const opacity = useTransform(k, [1, 0.75, 0], [0, 1, 1])
  return { transform, opacity }
}

function Watch({ p, built }) {
  const s = built ? null : {
    back:  usePart(p, 'back',  { x: 0, y: 160, z: -420, rx: 30 }),
    dial:  usePart(p, 'dial',  { x: 0, y: -60, z: 260, rz: -40 }),
    ticks: usePart(p, 'ticks', { x: 0, y: 0, z: 380, rz: 90, s: 0.3 }),
    bezel: usePart(p, 'bezel', { x: 0, y: -220, z: 180, rx: -40 }),
    marks: usePart(p, 'marks', { x: 0, y: 0, z: 520, rz: -120, s: 0.5 }),
    hands: usePart(p, 'hands', { x: 180, y: -140, z: 420, rz: 160 }),
    crown: usePart(p, 'crown', { x: 0, y: -260, z: 120 }),
    glass: usePart(p, 'glass', { x: -200, y: 0, z: 600, s: 0.2 }),
  }
  const part = (key) => (s ? { style: s[key] } : {})
  return (
    <div className="watch">
      <motion.div className="watch-crown" {...part('crown')}><i /><b /></motion.div>
      <motion.div className="watch-back" {...part('back')} />
      <motion.div className="watch-bezel" {...part('bezel')} />
      <motion.div className="watch-dial" {...part('dial')} />
      <motion.div className="watch-ticks" {...part('ticks')}>
        {Array.from({ length: 60 }).map((_, i) => <i key={i} style={{ '--k': i }} />)}
      </motion.div>
      <motion.div className="watch-marks" {...part('marks')}>
        {MARKS.map((m, i) => (
          <span key={m} className="watch-mark" style={{ '--q': i }}><span>{m}</span></span>
        ))}
      </motion.div>
      <motion.div className="watch-hands" {...part('hands')}>
        <span className="watch-hand is-min" /><span className="watch-hand is-sec" /><span className="watch-cap" />
      </motion.div>
      <motion.div className="watch-glass" {...part('glass')} />
    </div>
  )
}

export function ForgeStatic({ still = false }) {
  return (
    <div className="container forge-static">
      <div className="forge-stage is-static">
        <div className="forge-glow is-on" aria-hidden="true" />
        <CoreCanvas still={still} className="is-static" fallback={<Watch built />} />
      </div>
      <ol className="forge-list">
        {STAGES.map(s => (
          <li key={s.k}><span className="forge-k">{s.k}</span><h3>{s.title}</h3><p>{s.body}</p></li>
        ))}
      </ol>
    </div>
  )
}

export default function Forge() {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const p = useSpring(scrollYProgress, { stiffness: 220, damping: 32, mass: 0.25, restDelta: 0.0005 })
  const tiltX = useTransform(p, [0, 0.85], [58, 0])
  const tiltZ = useTransform(p, [0, 0.85], [-18, 0])
  const scale = useTransform(p, [0, 0.85, 1], [0.86, 1, 1.04])
  const glow = useTransform(p, [0.7, 0.95], [0, 1])
  const [stage, setStage] = useState(0)
  useMotionValueEvent(p, 'change', v => {
    let s = 0
    STAGES.forEach((st, i) => { if (v >= st.at) s = i })
    setStage(s)
  })

  return (
    <div className="forge" ref={ref}>
      <div className="forge-sticky">
        <div className="container forge-layout">
          <div className="forge-copy">
            <span className="forge-eyebrow">How it’s made</span>
            <div className="forge-stages">
              {STAGES.map((s, i) => (
                <div key={s.k} className={'forge-stage-text' + (i === stage ? ' is-on' : '')} aria-hidden={i !== stage}>
                  <span className="forge-k">{s.k} / 03</span>
                  <h2>{s.title}</h2>
                  <p>{s.body}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="forge-stage">
            <motion.div className="forge-glow" style={{ opacity: glow }} aria-hidden="true" />
            <CoreCanvas
              progress={p}
              fallback={(
                <motion.div className="forge-rig" style={{ rotateX: tiltX, rotateZ: tiltZ, scale }} aria-hidden="true">
                  <Watch p={p} />
                </motion.div>
              )}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
