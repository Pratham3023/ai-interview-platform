import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useScroll, useTransform, useSpring, useMotionValueEvent } from 'framer-motion'
import Lenis from 'lenis'
import { useReducedMotion } from '../context/MotionPref'
import {
  LayoutDashboard, FileText, Map, Settings, Brain, Briefcase, MessagesSquare, Code2,
  FileBarChart, Timer, Mic, AudioLines, Route, ScanText, ArrowRight, Server, Database,
  Monitor, Layers, BarChart3, Bot, Cloud, Workflow, Network, Cpu, Terminal,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Wordmark, Turn, Eclipse } from '../components/Marks'
import { Reveal, Stagger, StaggerItem } from '../components/Reveal'
import { Tilt, CountUp, GrowBar, useSpotlight, usePointerParallax, MotionToggle, Magnetic, MaskHeading, Kicker } from '../components/Motion'
import Ridgelines from '../components/Ridgelines'
import Circuit from '../components/Circuit'
import Backdrop from '../components/Backdrop'

const ROUNDS = [
  { icon: FileText, title: 'Upload your resume', meta: 'PDF · about a minute',
    body: 'We read the skills you list and group them by subject, so every question matches what you say you know.' },
  { icon: Brain, title: 'Aptitude round', meta: '15 questions · timed',
    body: 'Multiple choice on reasoning and numbers. Jump between questions; a section timer keeps the pace honest.' },
  { icon: Briefcase, title: 'Role round', meta: '15 questions · timed',
    body: 'Multiple choice written for the role you pick, from backend to ML to cloud. Not listed? Type your own.' },
  { icon: MessagesSquare, title: 'Deep-dive follow-ups', meta: '5 questions · speak or type',
    body: 'Open questions aimed at where you struggled. Say your answer out loud and see how confident you sounded.' },
  { icon: Code2, title: 'Coding round', meta: '2 problems · auto-graded',
    body: 'One easy and one medium problem in a real code editor. Run the samples, then submit against hidden tests.' },
  { icon: FileBarChart, title: 'Report and study plan', meta: 'Instant',
    body: 'A straight verdict, scores by round and topic, written feedback, and a plan that starts with the basics you’re missing.' },
]

const FEATURES = [
  { icon: ScanText, title: 'Questions from your resume', body: 'Skills you list become the topics you’re asked about.', wide: true, demo: 'skills' },
  { icon: Timer, title: 'Timed like the real thing', body: 'Each section has its own clock. Run out and it moves on.', demo: 'timer' },
  { icon: AudioLines, title: 'Speak your answers', body: 'Dictate follow-ups and get a read on how confident you sounded.', demo: 'wave' },
  { icon: Terminal, title: 'A real code editor', body: 'Syntax highlighting, sample runs and hidden test cases.', demo: 'code' },
  { icon: Route, title: 'A study plan, basics first', body: 'Weak topics ordered so each one builds on the last.', demo: 'plan' },
]

const PREVIEW_TOPICS = [
  { topic: 'Python', score: 82 },
  { topic: 'DBMS', score: 78 },
  { topic: 'Operating systems', score: 49, weak: true },
  { topic: 'Computer networks', score: 41, weak: true },
]

const ROLES = [
  { name: 'Software Engineer', icon: Cpu }, { name: 'Backend Developer', icon: Server },
  { name: 'Frontend Developer', icon: Monitor }, { name: 'Full Stack Developer', icon: Layers },
  { name: 'Data Engineer', icon: Database }, { name: 'Data Scientist', icon: BarChart3 },
  { name: 'ML Engineer', icon: Bot }, { name: 'DevOps Engineer', icon: Workflow },
  { name: 'System Design Engineer', icon: Network }, { name: 'Cloud Engineer', icon: Cloud },
]

const STATS = [
  { value: 37, label: 'questions in one sitting' },
  { value: 4, label: 'timed rounds' },
  { value: 10, label: 'roles to pick from', suffix: '+' },
  { value: 2, label: 'coding problems, auto-graded' },
]

const TICKER = [
  { icon: ScanText, text: 'Resume-aware questions' }, { icon: Timer, text: 'Section timers' },
  { icon: Code2, text: 'Real code editor' }, { icon: Mic, text: 'Spoken answers' },
  { icon: AudioLines, text: 'Voice confidence' }, { icon: MessagesSquare, text: 'Deep-dive follow-ups' },
  { icon: FileBarChart, text: 'Scored report' }, { icon: Route, text: 'Study plan' },
]

const useMedia = (q) => {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

/* ── Report preview ─────────────────────────────────────────────── */
function AppPreview() {
  return (
    <div className="app-frame">
      <div className="app-top">
        <span className="app-dots" aria-hidden="true"><i /><i /><i /></span>
        <Wordmark />
        <span style={{ marginLeft: 12 }}>Report for Backend Developer</span>
        <span style={{ marginLeft: 'auto' }}>10 Nov 2026</span>
      </div>
      <div className="app-body">
        <nav className="app-side" aria-hidden="true">
          <span><LayoutDashboard size={16} strokeWidth={1.75} /> Dashboard</span>
          <span className="is-on"><FileText size={16} strokeWidth={1.75} /> Reports</span>
          <span><Map size={16} strokeWidth={1.75} /> Study plan</span>
          <span><Settings size={16} strokeWidth={1.75} /> Settings</span>
        </nav>
        <div className="app-main">
          <div className="app-card" style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
            <div>
              <span className="label">The interviewer’s verdict</span>
              <p style={{ color: 'var(--text)', fontSize: '1.35rem', fontWeight: 500, letterSpacing: '-0.02em', lineHeight: 1.25, maxWidth: '24ch' }}>
                You’re close. Networking and OS are holding you back.
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <CountUp value={68} className="verdict-num" style={{ fontSize: '3.6rem', display: 'block' }} />
              <div className="verdict-of">out of 100</div>
            </div>
          </div>
          <div className="app-card">
            <span className="label">Topics, weakest last</span>
            {PREVIEW_TOPICS.map(t => (
              <div key={t.topic} className={'bar-row' + (t.weak ? ' is-weak' : '')} style={{ gridTemplateColumns: 'minmax(90px, 1fr) 1.4fr 28px', fontSize: '0.9rem', padding: '6px 0' }}>
                <span>{t.topic}</span>
                <GrowBar value={t.score} />
                <span className="bar-value">{t.score}</span>
              </div>
            ))}
          </div>
          <div className="app-card">
            <span className="label">Next on your study plan</span>
            <ol style={{ paddingLeft: '1.2em', display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text)', fontSize: '0.92rem' }}>
              <li>OSI and TCP/IP layers</li>
              <li>TCP congestion control</li>
              <li>Virtual memory and paging</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── Rounds: a 3D card deck that deals itself as you scroll ─────── */
function DeckCard({ round, i, pos, n }) {
  const Icon = round.icon
  // d > 0: still waiting in the pile; d < 0: already dealt
  const transform = useTransform(pos, v => {
    const d = i - v
    if (d >= 0) {
      // the pile fans back and up, each card turned a hair off square like a real stack
      const k = Math.min(d, 3.2)
      const ease = 1 - Math.pow(1 - Math.min(d, 1), 3)
      const z = -k * 90
      const y = -k * 26
      const rz = (i % 2 ? 1 : -1) * Math.min(d, 2) * 1.6
      const rx = ease * 6 + k * 2
      return `translate3d(0, ${y}px, ${z}px) rotateX(${rx}deg) rotateZ(${rz}deg)`
    }
    // dealt: picked up toward you and carried off the top, turning slightly as it goes
    const k = Math.min(-d, 1.3)
    const lift = 1 - Math.pow(1 - Math.min(-d, 1), 2.2)
    return `translate3d(${-k * 28}px, ${-lift * 330}px, ${lift * 90}px) rotateX(${-lift * 22}deg) rotateZ(${-k * 6}deg)`
  })
  const opacity = useTransform(pos, v => {
    const d = i - v
    if (d >= 0) return d > 3.2 ? 0 : 1
    // stays solid while it's carried up, then fades once it has cleared the next card
    return Math.max(0, Math.min(1, (1 + d) / 0.45))
  })
  // cards further back sink into shadow instead of turning see-through
  const shade = useTransform(pos, v => {
    const d = i - v
    return d > 0 ? Math.min(0.78, d * 0.3) : 0
  })
  const glow = useTransform(pos, v => Math.max(0, 1 - Math.abs(i - v) * 1.8))
  // big numeral drifts against the card for a little inner depth
  const numY = useTransform(pos, v => (i - v) * 40)

  return (
    <motion.article className="deck-card" style={{ transform, opacity, zIndex: n - i }} aria-hidden="true">
      <motion.span className="deck-card-shade" style={{ opacity: shade }} />
      <motion.span className="deck-card-glow" style={{ opacity: glow }} />
      <span className="deck-card-clip"><motion.span className="deck-card-num" style={{ y: numY }}>{String(i + 1).padStart(2, '0')}</motion.span></span>
      <div className="deck-card-top">
        <span className="icon-chip icon-chip-lg"><Icon size={22} strokeWidth={1.6} /></span>
        <span className="deck-card-step">{String(i + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}</span>
      </div>
      <h3>{round.title}</h3>
      <p>{round.body}</p>
      <span className="deck-card-meta">{round.meta}</span>
    </motion.article>
  )
}

function RoundsDeck() {
  const ref = useRef(null)
  const n = ROUNDS.length
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  // hold on the first and last card for a moment
  const raw = useTransform(scrollYProgress, [0.04, 0.94], [0, n - 1], { clamp: true })
  // a soft spring between scroll and cards, so a flick of the wheel glides instead of jumping
  const pos = useSpring(raw, { stiffness: 90, damping: 22, mass: 0.5, restDelta: 0.0005 })
  const fill = useTransform(pos, [0, n - 1], ['0%', '100%'])
  const [active, setActive] = useState(0)
  useMotionValueEvent(pos, 'change', v => setActive(Math.min(n - 1, Math.max(0, Math.floor(v + 0.45)))))

  return (
    <div className="deck-scroll" ref={ref} style={{ height: `${n * 75 + 40}vh` }}>
      <div className="deck-sticky">
        <div className="container deck-layout">
          <div className="deck-copy">
            <Kicker n="01">How it works</Kicker>
            <MaskHeading text="One sitting, six steps, start to finish" />
            <p className="section-lede">About 37 questions. Leave whenever you need to; your answers are saved.</p>
            <ol className="deck-steps">
              <motion.span className="deck-steps-fill" style={{ height: fill }} aria-hidden="true" />
              {ROUNDS.map((r, i) => {
                const Icon = r.icon
                return (
                  <li key={r.title} className={i === active ? 'is-active' : i < active ? 'is-past' : ''}>
                    <span className="deck-step-dot"><Icon size={14} strokeWidth={1.8} /></span>
                    <span className="deck-step-title">{r.title}</span>
                    <span className="deck-step-meta">{r.meta}</span>
                  </li>
                )
              })}
            </ol>
          </div>
          <div className="deck-stage">
            <div className="deck-floor" aria-hidden="true" />
            {/* back to front, so paint order matches depth */}
            {ROUNDS.map((r, i) => ({ r, i })).reverse().map(({ r, i }) => <DeckCard key={r.title} round={r} i={i} pos={pos} n={n} />)}
          </div>
        </div>
      </div>
    </div>
  )
}

function RoundsGrid() {
  return (
    <div className="container section">
      <Reveal className="section-head">
        <Kicker n="01">How it works</Kicker>
        <MaskHeading text="One sitting, six steps, start to finish" />
        <p className="section-lede">About 37 questions. Leave whenever you need to; your answers are saved.</p>
      </Reveal>
      <Stagger as="ol" className="steps steps-6" gap={0.08}>
        {ROUNDS.map((r, i) => {
          const Icon = r.icon
          return (
            <StaggerItem as="li" key={r.title} className="step glass">
              <div className="deck-card-top">
                <span className="icon-chip"><Icon size={18} strokeWidth={1.7} /></span>
                <span className="deck-card-step">{String(i + 1).padStart(2, '0')}</span>
              </div>
              <h3>{r.title}</h3>
              <p>{r.body}</p>
              <span className="deck-card-meta">{r.meta}</span>
            </StaggerItem>
          )
        })}
      </Stagger>
    </div>
  )
}

/* ── Little live demos inside the feature cards ─────────────────── */
function FeatureDemo({ kind }) {
  if (kind === 'skills') return (
    <div className="demo-skills" aria-hidden="true">
      {['Python', 'PostgreSQL', 'Docker', 'REST APIs', 'Redis', 'Linux', 'Git', 'AWS'].map((s, i) => (
        <span key={s} className="tag demo-skill" style={{ '--i': i }}>{s}</span>
      ))}
    </div>
  )
  if (kind === 'timer') return (
    <div className="demo-timer" aria-hidden="true">
      <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" className="demo-timer-track" /><circle cx="60" cy="60" r="50" className="demo-timer-arc" /></svg>
      <span>14:59</span>
    </div>
  )
  if (kind === 'wave') return (
    <div className="demo-wave" aria-hidden="true">
      {Array.from({ length: 28 }).map((_, i) => <i key={i} style={{ '--i': i }} />)}
    </div>
  )
  if (kind === 'code') return (
    <pre className="demo-code" aria-hidden="true">
      <span className="k">def</span> <span className="f">two_sum</span>(nums, target):{'\n'}
      {'    '}seen = {'{}'}{'\n'}
      {'    '}<span className="k">for</span> i, n <span className="k">in</span> enumerate(nums):{'\n'}
      {'        '}<span className="k">if</span> target - n <span className="k">in</span> seen:{'\n'}
      {'            '}<span className="k">return</span> [seen[target - n], i]{'\n'}
      {'        '}seen[n] = i<span className="caret" />
    </pre>
  )
  if (kind === 'plan') return (
    <ol className="demo-plan" aria-hidden="true">
      {['OSI and TCP/IP layers', 'TCP congestion control', 'Processes and threads', 'Virtual memory and paging'].map((t, i) => (
        <li key={t} style={{ '--i': i }}><span className="demo-plan-n">{i + 1}</span>{t}</li>
      ))}
    </ol>
  )
  return null
}

export default function Landing() {
  const { user } = useAuth()
  const startHref = user ? '/upload' : '/register'
  const startLabel = user ? 'Start a new interview' : 'Start practising'
  const reduce = useReducedMotion()
  const wide = useMedia('(min-width: 980px)')
  const spot = useSpotlight()

  // Whole-page progress bar
  const { scrollYProgress: pageProgress, scrollY } = useScroll()
  const scrollRef = useRef(0)
  useMotionValueEvent(scrollY, 'change', v => { scrollRef.current = v })

  // Weighted, inertial scrolling on this page only. Native scrolling comes back
  // on every other page (the interview and code editor never see this).
  useEffect(() => {
    if (reduce) return
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.95, anchors: { offset: -72 } })
    let id = requestAnimationFrame(function raf(t) { lenis.raf(t); id = requestAnimationFrame(raf) })
    return () => { cancelAnimationFrame(id); lenis.destroy() }
  }, [reduce])

  // A soft light that trails the cursor across the page
  const lightRef = useRef(null)
  useEffect(() => {
    if (reduce || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, id
    const onMove = e => { tx = e.clientX; ty = e.clientY }
    const tick = () => {
      x += (tx - x) * 0.09; y += (ty - y) * 0.09
      if (lightRef.current) lightRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`
      id = requestAnimationFrame(tick)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    id = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(id); window.removeEventListener('pointermove', onMove) }
  }, [reduce])

  // Hero drifts up and fades as you scroll away; the circuit lags behind for depth
  const heroY        = useTransform(scrollY, [0, 600], [0, -110])
  const heroOpacity  = useTransform(scrollY, [0, 480], [1, 0])
  const circuitY     = useTransform(scrollY, [0, 600], [0, -40])
  const circuitScale = useTransform(scrollY, [0, 600], [1, 1.08])
  const flareY       = useTransform(scrollY, [0, 600], [0, 140])
  const ridgeY       = useTransform(scrollY, [0, 700], [0, 120])
  const ridgeO       = useTransform(scrollY, [0, 700], [1, 0.35])

  // The circuit leans toward the pointer, like a board on a desk
  const par = usePointerParallax(1)
  const circuitRotX = useTransform(par.y, v => 14 - v * 6)
  const circuitRotY = useTransform(par.x, v => v * 8)
  const copyX = useTransform(par.x, v => v * -8)

  // Report preview tilts up and lights as it enters
  const stageRef = useRef(null)
  const { scrollYProgress } = useScroll({ target: stageRef, offset: ['start end', 'start 0.25'] })
  const rotateX = useTransform(scrollYProgress, [0, 1], [24, 0])
  const scale   = useTransform(scrollYProgress, [0, 1], [0.9, 1])
  const y       = useTransform(scrollYProgress, [0, 1], [60, 0])
  const light   = useTransform(scrollYProgress, [0, 1], [0.25, 1])
  const frameStyle = reduce ? undefined : { rotateX, scale, y }

  // Closing planet rises into view
  const closingRef = useRef(null)
  const { scrollYProgress: closingProgress } = useScroll({ target: closingRef, offset: ['start end', 'end end'] })
  const planetY = useTransform(closingProgress, [0, 1], [180, 0])

  const heroIntro = reduce ? {} : {
    initial: 'hidden', animate: 'show',
    variants: { hidden: {}, show: { transition: { staggerChildren: 0.1, delayChildren: 0.1 } } },
  }
  const introItem = {
    hidden: { opacity: 0, y: 22, filter: 'blur(8px)' },
    show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.8, ease: [0.16, 1, 0.3, 1] } },
  }
  const headline = 'Interview practice that pushes back.'.split(' ')

  return (
    <div>
      <Backdrop />
      {!reduce && <div className="cursor-light" ref={lightRef} aria-hidden="true" />}
      <div className="page-layer">
      {!reduce && <motion.div className="scroll-progress" style={{ scaleX: pageProgress }} aria-hidden="true" />}

      {!user && (
        <header className="site-nav glass-bar">
          <div className="container site-nav-inner">
            <Wordmark />
            <nav className="site-links" aria-label="Sections">
              <a href="#how">How it works</a>
              <a href="#features">Features</a>
              <a href="#report">The report</a>
              <a href="#roles">Roles</a>
            </nav>
            <div className="site-actions">
              <MotionToggle />
              <Link to="/login" className="btn btn-ghost">Sign in</Link>
              <Link to="/register" className="btn btn-primary">Start free</Link>
            </div>
          </div>
        </header>
      )}

      <section className={'hero2' + (user ? ' under-appnav' : '')}>
        <motion.div className="hero2-flare" aria-hidden="true" style={reduce ? undefined : { y: flareY }} />
        <motion.div className="hero2-ridges" aria-hidden="true" style={reduce ? undefined : { y: ridgeY, opacity: ridgeO }}>
          <Ridgelines reduced={reduce} scrollRef={scrollRef} />
        </motion.div>

        <motion.div className="container hero2-content" style={reduce ? undefined : { y: heroY, opacity: heroOpacity, x: copyX }}>
          <motion.div {...heroIntro}>
            <motion.div variants={introItem} className="pill glass-pill"><b>New</b> Timed coding round and spoken answers</motion.div>
            <motion.h1 variants={reduce ? undefined : { hidden: {}, show: { transition: { staggerChildren: 0.06 } } }} aria-label={headline.join(' ')}>
              {headline.map((w, i) => (
                <React.Fragment key={i}>
                  <motion.span
                    className="hero-word"
                    aria-hidden="true"
                    variants={reduce ? undefined : {
                      hidden: { opacity: 0, y: '0.5em', rotateX: -70, filter: 'blur(10px)' },
                      show: { opacity: 1, y: 0, rotateX: 0, filter: 'blur(0px)', transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } },
                    }}
                  >{w}</motion.span>{i < headline.length - 1 ? ' ' : ''}
                </React.Fragment>
              ))}
            </motion.h1>
            <motion.p variants={introItem} className="hero2-lede">
              Upload your resume and sit a technical interview built around it. Answer well
              and the questions get harder; struggle and they dig in. Then see exactly what to fix.
            </motion.p>
            <motion.div variants={introItem} className="hero-actions">
              <Magnetic><Link to={startHref} className="btn btn-primary btn-lg btn-arrow">{startLabel} <ArrowRight size={18} /></Link></Magnetic>
              <a href="#how" className="btn btn-secondary btn-lg">See how it works</a>
            </motion.div>
          </motion.div>
        </motion.div>

        <motion.div
          className="hero2-circuit"
          style={reduce ? undefined : { y: circuitY, scale: circuitScale }}
          initial={reduce ? undefined : { opacity: 0 }}
          animate={reduce ? undefined : { opacity: 1 }}
          transition={{ duration: 1.2, delay: 0.5 }}
        >
          <motion.div className="circuit-3d" style={reduce ? undefined : { rotateX: circuitRotX, rotateY: circuitRotY }}>
            <Circuit />
          </motion.div>
        </motion.div>
      </section>

      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {[...TICKER, ...TICKER].map((t, i) => {
            const Icon = t.icon
            return <span key={i} className="ticker-item"><Icon size={16} strokeWidth={1.7} />{t.text}</span>
          })}
        </div>
      </div>

      <section id="how" className="how">
        {wide && !reduce ? <RoundsDeck /> : <RoundsGrid />}
      </section>

      <section id="features" className="section">
        <div className="container">
          <Reveal className="section-head center">
            <Kicker n="02">Features</Kicker>
            <MaskHeading text="Everything a real interview throws at you" />
            <p className="section-lede">Built to feel like the room, not a quiz.</p>
          </Reveal>
          <Stagger className="bento" gap={0.08} onPointerMove={spot}>
            {FEATURES.map(f => {
              const Icon = f.icon
              return (
                <StaggerItem key={f.title} className={'bento-cell' + (f.wide ? ' is-wide' : '')}>
                  <Tilt className="bento-card glass spot" max={5}>
                    <span className="icon-chip"><Icon size={18} strokeWidth={1.7} /></span>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                    <div className="bento-demo"><FeatureDemo kind={f.demo} /></div>
                  </Tilt>
                </StaggerItem>
              )
            })}
          </Stagger>
        </div>
      </section>

      <section className="stats-band" aria-label="At a glance">
        <Stagger className="container stats" gap={0.1}>
          {STATS.map(s => (
            <StaggerItem key={s.label} className="stat">
              <CountUp value={s.value} suffix={s.suffix || ''} className="stat-num" />
              <span className="stat-label">{s.label}</span>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      <section id="report" className="showcase">
        <Reveal className="container section-head center">
          <Kicker n="03">The report</Kicker>
          <MaskHeading text="Then you get the report" />
          <p className="section-lede">A straight verdict, scores by topic, and a study plan that starts with the basics.</p>
        </Reveal>
        <Eclipse />
        <div className="stage" ref={stageRef} aria-label="Preview of an interview report">
          <motion.div className="stage-light" style={reduce ? undefined : { opacity: light }} aria-hidden="true" />
          <div className="container">
            <motion.div style={frameStyle}>
              <Tilt max={4} scale={1} glare={false}>
                <AppPreview />
              </Tilt>
            </motion.div>
          </div>
        </div>
      </section>

      <section id="follow-ups" className="section" style={{ paddingTop: 0 }}>
        <div className="container split">
          <Reveal>
            <Kicker n="04">Follow-ups</Kicker>
            <MaskHeading text="Follow-ups that react to what you said" />
            <p>
              The deep-dive questions aren’t from a fixed list. Each one is written from
              your resume and from the topics you found hardest in the
              multiple-choice rounds.
            </p>
            <p>
              Get one right and the next goes deeper. Miss something and it comes back
              to it from another angle, the way a real interviewer would.
            </p>
          </Reveal>
          <Tilt max={5} className="chat-tilt">
            <Stagger className="panel glass" gap={0.5} delay={0.15} amount={0.4} style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-label="Example exchange">
              <StaggerItem style={{ display: 'flex', flexDirection: 'column' }}>
                <Turn who="them" level={2}>Your resume mentions PostgreSQL. Two transactions update the same row and one update is lost. What happened?</Turn>
              </StaggerItem>
              <StaggerItem style={{ display: 'flex', flexDirection: 'column' }}>
                <Turn who="you">Both read the old value before either wrote, so the second overwrote the first. I’d lock the row with SELECT … FOR UPDATE.</Turn>
              </StaggerItem>
              <StaggerItem style={{ display: 'flex', flexDirection: 'column' }}>
                <Turn who="them" level={3}>Good. Now say you can’t hold locks that long. What catches it instead?</Turn>
              </StaggerItem>
            </Stagger>
          </Tilt>
        </div>
      </section>

      <section id="roles" className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <Reveal className="section-head center">
            <Kicker n="05">Roles</Kicker>
            <MaskHeading text="Built for the role you want" />
            <p className="section-lede">Role questions and follow-ups change with your pick. Not listed? Type your own.</p>
          </Reveal>
        </div>
        <ul className="visually-hidden">{ROLES.map(r => <li key={r.name}>{r.name}</li>)}</ul>
        <div className="role-marquee" aria-hidden="true">
          {[0, 5].map(shift => {
            const row = [...ROLES.slice(shift), ...ROLES.slice(0, shift)]
            return (
              <div key={shift} className={'marquee-row' + (shift ? ' is-reverse' : '')}>
                <div className="marquee-track">
                  {[...row, ...row].map((r, i) => {
                    const Icon = r.icon
                    return <span key={i} className="role-chip glass-pill"><Icon size={16} strokeWidth={1.7} /> {r.name}</span>
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="closing" ref={closingRef}>
        <Reveal className="container" style={{ position: 'relative', zIndex: 1 }}>
          <MaskHeading text="Make your next interview a rehearsal." />
          <p>Free. All you need is a PDF of your resume.</p>
          <Magnetic><Link to={startHref} className="btn btn-primary btn-lg btn-arrow">{startLabel} <ArrowRight size={18} /></Link></Magnetic>
        </Reveal>
        <div className="closing-ridges" aria-hidden="true"><Ridgelines reduced={reduce} scrollRef={scrollRef} /></div>
        <motion.div className="closing-planet" style={reduce ? undefined : { y: planetY }}>
          <Eclipse />
        </motion.div>
      </section>

      <footer className="landing-footer">
        <div className="container landing-footer-inner">
          <Wordmark />
          <nav aria-label="Legal">
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
          <span>© 2026 InterviewAI</span>
        </div>
      </footer>
      </div>
    </div>
  )
}
