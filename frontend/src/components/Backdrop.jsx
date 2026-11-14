import React from 'react'
import { motion, useScroll, useSpring, useTime, useTransform } from 'framer-motion'

/*
 * One continuous background for a whole page, built to match the hero circuit:
 *  - soft pools of silver light that drift as you scroll,
 *  - a faint circuit-board grid that slides at parallax speed, lit by a scan
 *    band that travels down the screen with your scroll position,
 *  - stage light beams from above that swing and widen as you scroll.
 * Everything follows scroll, eased so it has a little weight.
 * Fixed, behind everything, decorative.
 */

const GRID = 56 // px between board lines; the parallax wraps on this so it never jumps

/*
 * Light beams: stage spotlights hanging above the page. As you scroll they
 * swing across, widen and brighten a little; at rest they sway very slowly.
 * Each beam is a blurred wedge moved only by transform, so the browser can
 * keep the blur cached and just rotate it.
 */
const BEAMS = [
  { x: 12, dir: -1, phase: 0.0, alpha: 0.85 },
  { x: 37, dir: 1,  phase: 1.3, alpha: 0.6 },
  { x: 63, dir: -1, phase: 2.4, alpha: 0.7 },
  { x: 88, dir: 1,  phase: 3.6, alpha: 0.9 },
]

function Beam({ x, dir, phase, alpha, p, time }) {
  const rotate = useTransform([p, time], ([v, t]) =>
    dir * (12 + 16 * Math.sin(v * 3.2 + phase)) + 1.6 * Math.sin(t / 2000 + phase))
  const scaleX = useTransform(p, [0, 1], [1, 1.5])
  const opacity = useTransform(p, [0, 0.5, 1], [alpha, alpha * 0.75, alpha])
  return (
    <motion.div className="beam" style={{ left: `${x}%`, rotate, opacity }}>
      <motion.div className="beam-cone" style={{ scaleX }} />
      <div className="beam-source" />
    </motion.div>
  )
}

export default function Backdrop({ intensity = 1 }) {
  const { scrollY, scrollYProgress } = useScroll()
  const p = useSpring(scrollYProgress, { stiffness: 60, damping: 22, mass: 0.6 })

  // Orb A: starts top-right, sweeps down and left
  const aX = useTransform(p, [0, 1], ['55vw', '-10vw'])
  const aY = useTransform(p, [0, 1], ['-18vh', '55vh'])
  const aS = useTransform(p, [0, 0.5, 1], [1, 1.25, 0.95])
  // Orb B: rises from bottom-left to the right
  const bX = useTransform(p, [0, 1], ['-12vw', '52vw'])
  const bY = useTransform(p, [0, 1], ['70vh', '-5vh'])
  // Orb C: a low horizon that brightens toward the end of the page
  const cO = useTransform(p, [0, 0.6, 1], [0.35, 0.55, 0.9])
  const warmth = useTransform(p, [0, 0.35, 0.7, 1], [0.9, 0.6, 0.75, 1])

  // Board: slides up at a third of scroll speed; scan band rides down the screen
  const boardY = useTransform(scrollY, v => -((v * 0.35) % GRID))
  const scan = useTransform(p, [0, 1], ['8%', '92%'])
  const tilt = useTransform(p, [0, 1], [0, -6])
  const time = useTime()

  return (
    <div className="backdrop" aria-hidden="true" style={{ '--intensity': intensity }}>
      <motion.div className="backdrop-layer" style={{ opacity: warmth }}>
        <motion.span className="orb orb-a" style={{ x: aX, y: aY, scale: aS }} />
        <motion.span className="orb orb-b" style={{ x: bX, y: bY }} />
        <motion.span className="orb orb-c" style={{ opacity: cO }} />
      </motion.div>

      <motion.div className="backdrop-board-wrap" style={{ '--scan': scan, rotateX: tilt }}>
        <motion.div className="backdrop-board" style={{ y: boardY }} />
        <motion.div className="backdrop-board is-lit" style={{ y: boardY }} />
      </motion.div>

      <div className="beams">
        {BEAMS.map(b => <Beam key={b.x} {...b} p={p} time={time} />)}
      </div>

      <div className="backdrop-vignette" />
      <div className="backdrop-grain" />
    </div>
  )
}
