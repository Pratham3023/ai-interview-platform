import React, { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useScroll, useTransform, useSpring, useMotionValueEvent } from 'framer-motion'
import Lenis from 'lenis'
import { useReducedMotion } from '../context/MotionPref'
import {
  LayoutDashboard, FileText, Map, Settings, Brain, Briefcase, MessagesSquare, Code2,
  FileBarChart, Timer, Mic, AudioLines, ScanText, ArrowRight, ArrowUpRight, Server, Database,
  Monitor, Layers, BarChart3, Bot, Cloud, Workflow, Network, Cpu, Terminal, ChevronsRight,
  CheckCircle2, Lock, GitBranch, Boxes, Users, ListChecks,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Wordmark, Turn } from '../components/Marks'
import { Reveal, Stagger, StaggerItem } from '../components/Reveal'
import { Tilt, CountUp, GrowBar, useSpotlight, MotionToggle, Magnetic, MaskHeading } from '../components/Motion'
import StudioBackdrop from '../components/StudioBackdrop'
import { shouldPlayIntro } from '../components/introState'

// the 3D pieces pull in three.js, so they load on their own
const Intro = lazy(() => import('../components/Intro'))
const Forge = lazy(() => import('../components/Forge'))
const ForgeStatic = lazy(() => import('../components/Forge').then(m => ({ default: m.ForgeStatic })))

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
  { title: 'Questions from your resume', body: 'Skills you list become the topics you’re asked about, so nothing comes out of nowhere.', visual: 'stack', span: 'is-half' },
  { title: 'Timed like the real thing', body: 'Each section has its own clock. Run out and it moves on, the way a real panel would.', visual: 'timer', span: 'is-half' },
  { title: 'Speak your answers', body: 'Dictate follow-ups and get a read on how confident you sounded.', visual: 'wave', span: 'is-third' },
  { title: 'A real code editor', body: 'Syntax highlighting, sample runs and hidden test cases.', visual: 'code', span: 'is-third' },
  { title: 'A study plan, basics first', body: 'Weak topics ordered so each one builds on the last.', visual: 'plan', span: 'is-third' },
]

const PREVIEW_TOPICS = [
  { topic: 'Python', score: 82 },
  { topic: 'DBMS', score: 78 },
  { topic: 'Operating systems', score: 49, weak: true },
  { topic: 'Computer networks', score: 41, weak: true },
]

const ROLES = [
  { name: 'Software Engineer', icon: Cpu, note: 'Data structures, OOP, systems basics' },
  { name: 'Backend Developer', icon: Server, note: 'APIs, databases, caching, concurrency' },
  { name: 'Frontend Developer', icon: Monitor, note: 'JavaScript, rendering, accessibility' },
  { name: 'Full Stack Developer', icon: Layers, note: 'Both ends, and the wire in between' },
  { name: 'Data Engineer', icon: Database, note: 'Pipelines, SQL, warehousing' },
  { name: 'Data Scientist', icon: BarChart3, note: 'Statistics, modelling, experiments' },
  { name: 'ML Engineer', icon: Bot, note: 'Training, serving, evaluation' },
  { name: 'DevOps Engineer', icon: Workflow, note: 'CI/CD, containers, observability' },
  { name: 'Cloud Engineer', icon: Cloud, note: 'Networking, IAM, managed services' },
]

const STATS = [
  { value: 37, label: 'Questions in one sitting', icon: ListChecks },
  { value: 4, label: 'Timed rounds', icon: Timer },
  { value: 10, label: 'Roles to pick from', suffix: '+', icon: Users },
  { value: 2, label: 'Coding problems', icon: Code2 },
]

// Topics that orbit the dial under the hero
const ORBIT_SET = [Cpu, Database, Network, Code2, Cloud, Server, Brain, Terminal, Lock, GitBranch, Boxes, Workflow, BarChart3, Bot]
const ORBIT = [...ORBIT_SET, ...ORBIT_SET]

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

/* ── Hero widgets: a little dashboard that assembles itself ─────── */

// where each card starts before it flies into place
const SCATTER = [
  { x: -260, y: 120, z: -400, rx: 40, ry: -30, rz: -12 },
  { x: -120, y: 220, z: -260, rx: 55, ry: -10, rz: 8 },
  { x: 0, y: 260, z: 200, rx: 60, ry: 0, rz: 0 },
  { x: 140, y: 200, z: -300, rx: 50, ry: 20, rz: -6 },
  { x: 280, y: 140, z: -420, rx: 35, ry: 35, rz: 14 },
  { x: -200, y: 300, z: -200, rx: 65, ry: -20, rz: 10 },
  { x: 220, y: 320, z: -240, rx: 60, ry: 25, rz: -10 },
]
// how far each card floats out of the board as you scroll away
const DEPTH = [20, 45, 80, 35, 15, 55, 30]

function Spark() {
  return (
    <svg className="w-spark" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sparkFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 32 L14 28 L26 30 L38 22 L52 24 L64 15 L78 18 L92 9 L106 11 L120 4 L120 40 L0 40 Z" fill="url(#sparkFill)" />
      <path d="M0 32 L14 28 L26 30 L38 22 L52 24 L64 15 L78 18 L92 9 L106 11 L120 4" fill="none" stroke="#fff" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function WidgetCard({ i, className = '', children, scrollY, reduce, ready }) {
  const s = SCATTER[i]
  const z = useTransform(scrollY, [0, 700], [0, DEPTH[i]])
  return (
    <motion.div
      className={'w-card ' + className}
      style={reduce ? undefined : { z }}
      initial={reduce ? false : { opacity: 0, x: s.x, y: s.y, z: s.z, rotateX: s.rx, rotateY: s.ry, rotateZ: s.rz }}
      animate={reduce || !ready ? undefined : { opacity: 1, x: 0, y: 0, z: 0, rotateX: 0, rotateY: 0, rotateZ: 0 }}
      transition={{ delay: 0.75 + i * 0.07, type: 'spring', stiffness: 70, damping: 16, mass: 0.9 }}
    >
      {children}
    </motion.div>
  )
}

function HeroWidgets({ scrollY, reduce, ready }) {
  const tilt = useTransform(scrollY, [0, 700], [6, 16])
  const lift = useTransform(scrollY, [0, 700], [0, -40])
  return (
    <motion.div className="w-board" style={reduce ? undefined : { rotateX: tilt, y: lift }} aria-hidden="true">
      <WidgetCard i={0} className="w-a" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-label">Overall score</span>
        <span className="w-big"><CountUp value={68} /><small> / 100</small></span>
        <span className="w-delta">+12 since last attempt</span>
        <Spark />
      </WidgetCard>

      <WidgetCard i={1} className="w-b" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-icon"><Brain size={18} strokeWidth={1.6} /></span>
        <span className="w-label">Aptitude round</span>
        <div className="w-timer">
          <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" className="w-timer-track" /><circle cx="32" cy="32" r="27" className="w-timer-arc" /></svg>
          <span>14:59</span>
        </div>
      </WidgetCard>

      <WidgetCard i={2} className="w-c is-feature" scrollY={scrollY} reduce={reduce} ready={ready}>
        <div className="w-row">
          <span className="w-label">Follow-up 3 of 5</span>
          <span className="w-live"><i /> Listening</span>
        </div>
        <p className="w-q">Two transactions update the same row and one update is lost. What happened?</p>
        <div className="w-orb"><span className="w-orb-core"><Mic size={26} strokeWidth={1.6} /></span></div>
        <div className="w-wave">{Array.from({ length: 22 }).map((_, k) => <i key={k} style={{ '--i': k }} />)}</div>
      </WidgetCard>

      <WidgetCard i={3} className="w-d" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-label">Topics</span>
        {PREVIEW_TOPICS.map(t => (
          <div key={t.topic} className={'w-bar' + (t.weak ? ' is-weak' : '')}>
            <span>{t.topic}</span><GrowBar value={t.score} weak={t.weak} height={4} />
          </div>
        ))}
      </WidgetCard>

      <WidgetCard i={4} className="w-e" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-icon"><Code2 size={18} strokeWidth={1.6} /></span>
        <span className="w-label">Coding round</span>
        <span className="w-ok"><CheckCircle2 size={16} /> 8 of 8 tests passed</span>
        <pre className="w-code"><span className="k">return</span> [seen[t - n], i]</pre>
      </WidgetCard>

      <WidgetCard i={5} className="w-f" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-label">Verdict</span>
        <p className="w-verdict">You’re close. Networking and OS are holding you back.</p>
      </WidgetCard>

      <WidgetCard i={6} className="w-g" scrollY={scrollY} reduce={reduce} ready={ready}>
        <span className="w-label">Study plan</span>
        <ol className="w-plan">
          <li><b>1</b>OSI and TCP/IP layers</li>
          <li><b>2</b>Virtual memory</li>
        </ol>
      </WidgetCard>
    </motion.div>
  )
}

/* ── Dial: topics orbiting a start button ───────────────────────── */
function Dial({ href }) {
  const n = ORBIT.length
  return (
    <div className="dial">
      <div className="dial-ring" aria-hidden="true">
        <div className="dial-spin">
          {ORBIT.map((Icon, k) => (
            <span key={k} className="dial-item" style={{ '--a': `${(360 / n) * k}deg` }}>
              <span className="dial-item-inner"><Icon size={20} strokeWidth={1.6} /></span>
            </span>
          ))}
        </div>
      </div>
      <Link to={href} className="dial-core" aria-label="Start practising">
        <span className="dial-core-glow" aria-hidden="true" />
        <ArrowRight size={26} strokeWidth={1.8} />
      </Link>
    </div>
  )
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

/* ── Rounds: a row of steps that slides past as you scroll ──────── */
function StepCard({ r, i, active }) {
  const Icon = r.icon
  const state = i === active ? ' is-active' : i < active ? ' is-past' : ''
  return (
    <article className={'flow-card' + state}>
      <span className="flow-glow" aria-hidden="true" />
      <div className="flow-top">
        <span className="flow-icon"><Icon size={20} strokeWidth={1.6} /></span>
        <span className="flow-num">{String(i + 1).padStart(2, '0')}</span>
      </div>
      <h3>{r.title}</h3>
      <p>{r.body}</p>
      <span className="flow-meta">{r.meta}</span>
    </article>
  )
}

function RoundsFlow() {
  const ref = useRef(null)
  const trackRef = useRef(null)
  const n = ROUNDS.length
  const [dist, setDist] = useState(0)
  useEffect(() => {
    const measure = () => {
      const t = trackRef.current
      if (t) setDist(Math.max(0, t.scrollWidth - t.parentElement.clientWidth))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const smooth = useSpring(scrollYProgress, { stiffness: 110, damping: 26, mass: 0.4, restDelta: 0.0005 })
  const x = useTransform(smooth, [0.06, 0.94], [0, -dist], { clamp: true })
  const fill = useTransform(smooth, [0.06, 0.94], ['0%', '100%'], { clamp: true })
  const [active, setActive] = useState(0)
  useMotionValueEvent(smooth, 'change', v => {
    const p = Math.min(1, Math.max(0, (v - 0.06) / 0.88))
    setActive(Math.min(n - 1, Math.floor(p * n * 0.999)))
  })

  return (
    <div className="flow-scroll" ref={ref} style={{ height: `${n * 55 + 60}vh` }}>
      <div className="flow-sticky">
        <div className="container flow-head">
          <MaskHeading className="lp-h2" text="Six steps, one sitting." />
          <p className="lp-lede">About 37 questions, start to finish. Leave whenever you need to; your answers are saved.</p>
        </div>
        <div className="flow-viewport">
          <motion.div className="flow-track" ref={trackRef} style={{ x }}>
            {ROUNDS.map((r, i) => (
              <React.Fragment key={r.title}>
                <StepCard r={r} i={i} active={active} />
                {i < n - 1 && (
                  <span className={'flow-arrow' + (i < active ? ' is-on' : '')} aria-hidden="true">
                    <ChevronsRight size={16} strokeWidth={2} />
                  </span>
                )}
              </React.Fragment>
            ))}
          </motion.div>
        </div>
        <div className="container flow-progress" aria-hidden="true">
          <span className="flow-progress-track"><motion.span className="flow-progress-fill" style={{ width: fill }} /></span>
          <span className="flow-progress-label">{String(active + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}</span>
        </div>
      </div>
    </div>
  )
}

function RoundsGrid() {
  return (
    <div className="container section">
      <div className="lp-head">
        <MaskHeading className="lp-h2" text="Six steps, one sitting." />
        <p className="lp-lede">About 37 questions, start to finish. Leave whenever you need to; your answers are saved.</p>
      </div>
      <Stagger as="ol" className="flow-grid" gap={0.08}>
        {ROUNDS.map((r, i) => (
          <StaggerItem as="li" key={r.title} style={{ display: 'flex' }}>
            <StepCard r={r} i={i} active={-1} />
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  )
}

/* ── Feature visuals ────────────────────────────────────────────── */
function FeatureVisual({ kind }) {
  if (kind === 'stack') return (
    <div className="v-stack" aria-hidden="true">
      <div className="v-iso">
        {[...Array(9)].map((_, k) => <span key={k} className={'v-tile' + (k === 4 ? ' is-lit' : '')} style={{ '--i': k }}>{k === 4 && <ScanText size={22} strokeWidth={1.6} />}</span>)}
      </div>
      <div className="v-stack-tags">
        {['Python', 'PostgreSQL', 'Docker', 'Redis', 'Linux'].map((s, k) => <span key={s} className="tag v-tag" style={{ '--i': k }}>{s}</span>)}
      </div>
    </div>
  )
  if (kind === 'timer') return (
    <div className="v-timer" aria-hidden="true">
      <div className="v-dial">
        {[...Array(60)].map((_, k) => <i key={k} style={{ '--k': k }} />)}
        <span className="v-needle" />
        <span className="v-dial-read">14:59<small>Role round</small></span>
      </div>
    </div>
  )
  if (kind === 'wave') return (
    <div className="v-wave" aria-hidden="true">
      <div className="v-wave-bars">{Array.from({ length: 34 }).map((_, k) => <i key={k} style={{ '--i': k }} />)}</div>
      <span className="v-wave-chip"><AudioLines size={14} /> Sounded confident</span>
    </div>
  )
  if (kind === 'code') return (
    <pre className="v-code" aria-hidden="true">
      <span className="k">def</span> <span className="f">two_sum</span>(nums, target):{'\n'}
      {'    '}seen = {'{}'}{'\n'}
      {'    '}<span className="k">for</span> i, n <span className="k">in</span> enumerate(nums):{'\n'}
      {'        '}<span className="k">if</span> target - n <span className="k">in</span> seen:{'\n'}
      {'            '}<span className="k">return</span> [seen[target - n], i]{'\n'}
      {'        '}seen[n] = i<span className="caret" />
    </pre>
  )
  if (kind === 'plan') return (
    <ol className="v-plan" aria-hidden="true">
      {['OSI and TCP/IP layers', 'TCP congestion control', 'Processes and threads', 'Virtual memory'].map((t, k) => (
        <li key={t} style={{ '--i': k }}><span>{k + 1}</span>{t}</li>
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
  // opening titles: once per session, never with reduced motion
  const [introOn, setIntroOn] = useState(() => !reduce && shouldPlayIntro())
  const ready = !introOn
  const spot = useSpotlight()

  const { scrollYProgress: pageProgress, scrollY } = useScroll()

  // Weighted, inertial scrolling on this page only; the app pages keep native scrolling
  useEffect(() => {
    if (reduce || !ready) return
    const lenis = new Lenis({ lerp: 0.1, anchors: { offset: -80 } })
    let id = requestAnimationFrame(function raf(t) { lenis.raf(t); id = requestAnimationFrame(raf) })
    return () => { cancelAnimationFrame(id); lenis.destroy() }
  }, [reduce, ready])

  // Hero: the arch of light sinks and the headline lifts away as you scroll
  const archY = useTransform(scrollY, [0, 700], [0, 120])
  const archScale = useTransform(scrollY, [0, 700], [1, 1.15])
  const copyY = useTransform(scrollY, [0, 600], [0, -60])
  const copyO = useTransform(scrollY, [0, 500], [1, 0.2])

  // Report preview tilts up as it enters
  const stageRef = useRef(null)
  const { scrollYProgress } = useScroll({ target: stageRef, offset: ['start end', 'start 0.2'] })
  const rotateX = useTransform(scrollYProgress, [0, 1], [28, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [0.88, 1])
  const frameStyle = reduce ? undefined : { rotateX, scale }

  // Closing: aurora drifts with scroll
  const closingRef = useRef(null)
  const { scrollYProgress: cp } = useScroll({ target: closingRef, offset: ['start end', 'end start'] })
  const auroraX = useTransform(cp, [0, 1], ['-12%', '12%'])
  const auroraR = useTransform(cp, [0, 1], [-14, 10])

  // Footer: the giant wordmark rises out of the floor
  const footRef = useRef(null)
  const { scrollYProgress: fp } = useScroll({ target: footRef, offset: ['start end', 'end end'] })
  const markY = useTransform(fp, [0, 1], ['45%', '8%'])

  const intro = (d = 0) => reduce ? {} : {
    initial: { opacity: 0, y: 24, filter: 'blur(10px)' },
    animate: ready ? { opacity: 1, y: 0, filter: 'blur(0px)' } : undefined,
    transition: { duration: 0.9, delay: d, ease: [0.16, 1, 0.3, 1] },
  }

  return (
    <div className="lp">
      <StudioBackdrop reduced={reduce} paused={introOn} />
      {introOn && !reduce && (
        <Suspense fallback={<div className="intro intro-wait" />}>
          <Intro onDone={() => setIntroOn(false)} />
        </Suspense>
      )}
      {!reduce && <motion.div className="scroll-progress" style={{ scaleX: pageProgress }} aria-hidden="true" />}

      {!user && (
        <header className="lp-nav">
          <div className="lp-nav-inner">
            <Wordmark />
            <nav className="lp-links" aria-label="Sections">
              <a href="#how">How it works</a>
              <a href="#features">Features</a>
              <a href="#report">The report</a>
              <a href="#roles">Roles</a>
            </nav>
            <div className="lp-actions">
              <MotionToggle />
              <Link to="/login" className="lp-signin">Sign in</Link>
              <Link to="/register" className="btn btn-primary lp-nav-cta">Start free <ArrowUpRight size={16} /></Link>
            </div>
          </div>
        </header>
      )}

      {/* ── Hero ── */}
      <section className={'lp-hero' + (user ? ' under-appnav' : '')}>
        <div className="lp-frame lp-hero-frame">
          <motion.div className="lp-arch" aria-hidden="true" style={reduce ? undefined : { y: archY, scale: archScale }}>
            <span className="lp-arch-ring" />
            <span className="lp-arch-glow" />
          </motion.div>
          <span className="lp-frame-stars" aria-hidden="true" />

          <motion.div className="lp-hero-copy" style={reduce ? undefined : { y: copyY, opacity: copyO }}>
            <motion.div {...intro(0)} className="lp-badge"><span>New</span> Timed coding round and spoken answers</motion.div>
            <motion.h1 {...intro(0.08)}>Interview practice<br />that pushes back.</motion.h1>
            <motion.p {...intro(0.18)} className="lp-hero-lede">
              Upload your resume and sit a technical interview built around it. Answer well and the
              questions get harder; struggle and they dig in.
            </motion.p>
            <motion.div {...intro(0.28)} className="lp-hero-cta">
              <Link to={startHref} className="lp-field">
                <FileText size={18} strokeWidth={1.6} />
                <span className="lp-field-text">Drop in your resume PDF</span>
                <span className="lp-field-btn">{startLabel} <ArrowRight size={16} /></span>
              </Link>
            </motion.div>
          </motion.div>

          <div className="w-stage">
            <HeroWidgets scrollY={scrollY} reduce={reduce} ready={ready} />
          </div>
        </div>
        <Dial href={startHref} />
      </section>

      {/* ── Stats ── */}
      <section className="lp-stats" aria-label="At a glance">
        <Reveal className="container">
          <p className="lp-stats-title">One interview.<br /><span>Every part of it.</span></p>
        </Reveal>
        <Stagger className="container lp-stats-row" gap={0.08}>
          {STATS.map(s => {
            const Icon = s.icon
            return (
              <StaggerItem key={s.label} className="lp-stat">
                <span className="lp-stat-icon"><Icon size={18} strokeWidth={1.6} /></span>
                <span>
                  <CountUp value={s.value} suffix={s.suffix || ''} className="lp-stat-num" />
                  <span className="lp-stat-label">{s.label}</span>
                </span>
              </StaggerItem>
            )
          })}
        </Stagger>
      </section>

      {/* ── Forged as you scroll ── */}
      <section className="lp-forge" aria-label="How an interview comes together">
        <Suspense fallback={<div className="forge-wait" />}>
          {wide && !reduce ? <Forge /> : <ForgeStatic still={reduce} />}
        </Suspense>
      </section>

      {/* ── How it works ── */}
      <section id="how" className="lp-how">
        {wide && !reduce ? <RoundsFlow /> : <RoundsGrid />}
      </section>

      {/* ── Features ── */}
      <section id="features" className="section">
        <div className="container">
          <div className="lp-head center">
            <MaskHeading className="lp-h2" text="Everything a real interview throws at you." />
            <p className="lp-lede">Built to feel like the room, not a quiz.</p>
          </div>
          <Stagger className="lp-bento" gap={0.08} onPointerMove={spot}>
            {FEATURES.map(f => (
              <StaggerItem key={f.title} className={'lp-bento-cell ' + f.span}>
                <article className="lp-feature spot">
                  <div className="lp-feature-visual"><FeatureVisual kind={f.visual} /></div>
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </article>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ── Report ── */}
      <section id="report" className="section lp-report">
        <div className="container lp-head center">
          <MaskHeading className="lp-h2" text="Then you get the report." />
          <p className="lp-lede">A straight verdict, scores by topic, and a study plan that starts with the basics.</p>
        </div>
        <div className="stage" ref={stageRef} aria-label="Preview of an interview report">
          <div className="lp-report-glow" aria-hidden="true" />
          <div className="container">
            <motion.div style={frameStyle} className="lp-report-frame">
              <Tilt max={4} scale={1} glare={false}>
                <AppPreview />
              </Tilt>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ── Follow-ups ── */}
      <section id="follow-ups" className="section">
        <div className="container split">
          <Reveal>
            <MaskHeading className="lp-h2" text="Follow-ups that react to what you said." />
            <p className="lp-lede" style={{ marginTop: 16 }}>
              The deep-dive questions aren’t from a fixed list. Each one is written from your resume
              and from the topics you found hardest in the multiple-choice rounds.
            </p>
            <p className="lp-lede">
              Get one right and the next goes deeper. Miss something and it comes back to it from
              another angle, the way a real interviewer would.
            </p>
          </Reveal>
          <Tilt max={5} className="chat-tilt">
            <Stagger className="panel lp-chat" gap={0.5} delay={0.15} amount={0.4} aria-label="Example exchange">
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

      {/* ── Roles ── */}
      <section id="roles" className="section">
        <div className="container lp-roles">
          <div className="lp-roles-side">
            <MaskHeading className="lp-h2" text="Built for the role you want." />
            <p className="lp-roles-foot">Not listed? Type your own role and the questions follow it.</p>
          </div>
          <Stagger as="ul" className="lp-roles-list" gap={0.05}>
            {ROLES.map(r => {
              const Icon = r.icon
              return (
                <StaggerItem as="li" key={r.name}>
                  <Link to={startHref} className="lp-role">
                    <span className="lp-role-icon"><Icon size={18} strokeWidth={1.6} /></span>
                    <span className="lp-role-name">{r.name}</span>
                    <span className="lp-role-note">{r.note}</span>
                    <ArrowUpRight size={18} className="lp-role-arrow" />
                  </Link>
                </StaggerItem>
              )
            })}
          </Stagger>
        </div>
      </section>

      {/* ── Closing ── */}
      <section className="lp-closing" ref={closingRef}>
        <div className="lp-frame lp-closing-frame">
          <motion.div className="lp-aurora" aria-hidden="true" style={reduce ? undefined : { x: auroraX, rotate: auroraR }}>
            <span className="lp-aurora-a" /><span className="lp-aurora-b" /><span className="lp-aurora-c" />
          </motion.div>
          <span className="lp-frame-stars" aria-hidden="true" />
          <Reveal className="lp-closing-copy">
            <MaskHeading className="lp-h2 lp-closing-h" text="Make your next interview a rehearsal." />
            <p className="lp-lede">Free. All you need is a PDF of your resume.</p>
            <Magnetic><Link to={startHref} className="btn btn-primary btn-lg btn-arrow">{startLabel} <ArrowRight size={18} /></Link></Magnetic>
          </Reveal>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="lp-footer" ref={footRef}>
        <div className="lp-frame lp-footer-frame">
          <div className="lp-footer-top">
            <Wordmark />
            <nav aria-label="Footer">
              <a href="#how">How it works</a>
              <a href="#features">Features</a>
              <a href="#roles">Roles</a>
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
            </nav>
            <span>© 2026 InterviewAI</span>
          </div>
          <motion.div className="lp-footer-mark" aria-hidden="true" style={reduce ? undefined : { y: markY }}>InterviewAI</motion.div>
        </div>
      </footer>
    </div>
  )
}
