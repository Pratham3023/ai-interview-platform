import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  LayoutGrid, Layers, Radar as RadarIcon, Target, History, Play, Trophy, Gauge, ClipboardList, Flame,
  Mic, ArrowRight, RotateCcw, BookOpen, ChevronRight, CircleCheck, CircleX, Clock3,
} from 'lucide-react'
import Shell, { Card, Delta, Empty, Skeleton, Drawer, Num, fmtDate, fmtAgo } from '../dash/Shell'
import { Bars, Lines, Radar, Bezel, Spark, Heatmap, Meter, MiniRing, SERIES, OK, scoreColor } from '../dash/charts'
import { dashboardAPI, resumeAPI, interviewAPI } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { sampleInsights } from '../dash/sample'

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'rounds', label: 'Rounds', icon: Layers },
  { id: 'skills', label: 'Skills and voice', icon: RadarIcon },
  { id: 'practice', label: 'Practice', icon: Target },
  { id: 'history', label: 'History', icon: History },
]

const ROUND_COLORS = { aptitude_mcq: SERIES[0], role_mcq: SERIES[1], adaptive: SERIES[2], coding: SERIES[3], communication: SERIES[4], confidence: SERIES[5] }

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Dashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const section = NAV.some(n => n.id === params.get('s')) ? params.get('s') : 'overview'
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [replay, setReplay] = useState(null)

  const load = () => {
    setError(null)
    dashboardAPI.getInsights().then(setData).catch(e => setError(e.message))
  }
  useEffect(load, [])

  const go = (s) => setParams(s === 'overview' ? {} : { s }, { replace: false })

  // Practice starts a new interview on the latest resume (setup lets them pick the role).
  const startInterview = async (focus) => {
    try {
      const list = await resumeAPI.listResumes()
      const latest = Array.isArray(list) && list.length ? list[list.length - 1] : null
      const id = latest?.resume_id || latest?.id
      if (!id) return navigate('/upload')
      navigate(`/interview/setup/${id}` + (focus ? `?focus=${encodeURIComponent(focus)}` : ''))
    } catch {
      navigate('/upload')
    }
  }

  const first = (data?.user?.name || user?.full_name || '').split(' ')[0]
  // Until a first interview is finished, show sample data (clearly labelled) so no panel is blank.
  const real = data
  const view = useMemo(() => (real && real.totals.completed === 0 ? { ...sampleInsights(real.user?.name), realHistory: real.history } : real), [real])
  const isSample = !!view?.sample
  const openOne = isSample ? (real.history || []).find(h => h.status !== 'completed') : null
  const replayOrNote = (id) => (String(id).startsWith('sample-') ? toast('That’s a sample interview. Finish one of your own to replay it.') : setReplay(id))

  const searchHit = (q) => {
    const s = q.trim().toLowerCase()
    if (!s) return
    if (view?.weak_topics?.some(w => w.topic.toLowerCase().includes(s))) return go('practice')
    if (view?.history?.some(h => (h.role || '').toLowerCase().includes(s))) return go('history')
    const n = NAV.find(n => n.label.toLowerCase().includes(s))
    if (n) return go(n.id)
    toast('Nothing matched “' + q + '”')
  }

  return (
    <Shell
      variant="user"
      nav={NAV.map(n => n.id === 'practice' && view?.weak_topics?.length ? { ...n, badge: view.weak_topics.length } : n)}
      active={section} onNav={go} home="/"
      title={first ? `${greeting()}, ${first}` : 'Your dashboard'}
      subtitle={real && !isSample ? `${data.totals.completed} finished interview${data.totals.completed === 1 ? '' : 's'} so far. Here is where you stand.` : 'Your practice record, scores and what to work on next.'}
      search={{ value: query, onChange: setQuery, onSubmit: searchHit, placeholder: 'Search topics, roles, sections…', label: 'Search your dashboard' }}
      tools={<button type="button" className="dbtn pri" style={{ height: 46, padding: '0 20px' }} onClick={() => startInterview()}><Play size={15} fill="currentColor" /> Start interview</button>}
      viewKey={section + (data ? '' : '-loading')}
    >
      {isSample && (
        <div className="dsh-sample">
          <div>
            <b>You’re looking at sample data.</b>
            <p>{openOne ? `You have ${real.totals.in_progress} unfinished interview${real.totals.in_progress === 1 ? '' : 's'}. Finish one and these panels fill with your own scores.` : 'Finish your first mock interview and every panel here fills with your own scores.'}</p>
          </div>
          {openOne
            ? <button className="dbtn pri" onClick={() => navigate(`/interview/${openOne.id}`)}><Play size={14} fill="currentColor" /> Resume interview</button>
            : <button className="dbtn pri" onClick={() => startInterview()}><Play size={14} fill="currentColor" /> Start your first interview</button>}
        </div>
      )}
      {error ? (
        <Card><Empty title="Couldn’t load your dashboard" action={<button className="dbtn" onClick={load}><RotateCcw size={14} /> Try again</button>}>{error}</Empty></Card>
      ) : !data ? (
        <Skeleton />
      ) : section === 'overview' ? (
        <Overview d={view} go={go} onReplay={replayOrNote} onPractice={startInterview} />
      ) : section === 'rounds' ? (
        <Rounds d={view} onReplay={replayOrNote} />
      ) : section === 'skills' ? (
        <Skills d={view} />
      ) : section === 'practice' ? (
        <Practice d={view} onPractice={startInterview} navigate={navigate} />
      ) : (
        <HistoryView d={view} onReplay={replayOrNote} filter={query} />
      )}

      <ReplayDrawer id={replay} onClose={() => setReplay(null)} navigate={navigate} />
    </Shell>
  )
}

/* ── Overview ─────────────────────────────────────────────── */

function Overview({ d, go, onReplay, onPractice }) {
  const r = d.readiness
  const tl = d.timeline.slice(-12)
  const week = d.streak
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="dsh-card hero">
        <Bezel value={r.score} target={r.target} size={210} label={`ready · goal ${r.target}`} />
        <div style={{ minWidth: 0 }}>
          <h2>{r.score >= d.pass_mark ? 'You’re interview-ready. Keep it there.' : `${Math.ceil(r.target - r.score)} points to your next goal`}</h2>
          <p>{r.score >= d.pass_mark
            ? 'Your last three interviews average above the pass mark. Practise your weakest topic to stay ahead.'
            : `Readiness weighs your last ${r.based_on || 3} interviews. ${d.weak_topics[0] ? `${d.weak_topics[0].topic} is your quickest win.` : 'Your weakest round is the quickest win.'}`}</p>
          <div className="hero-stats">
            <HeroStat icon={Trophy} label="Best score" value={d.totals.best} unit="/100" acc={scoreColor(d.totals.best, d.pass_mark)}
              viz={<MiniRing value={d.totals.best} size={46} color={scoreColor(d.totals.best, d.pass_mark)} />} />
            <HeroStat icon={Gauge} label="Average" value={d.totals.average} unit="/100" acc={scoreColor(d.totals.average, d.pass_mark)}
              viz={<MiniRing value={d.totals.average} size={46} color={scoreColor(d.totals.average, d.pass_mark)} />} />
            <HeroStat icon={ClipboardList} label="Interviews" value={d.totals.interviews} acc={SERIES[2]}
              viz={<Spark values={d.timeline.slice(-8).map(t => t.overall)} width={64} height={34} color={SERIES[2]} />} />
            <HeroStat icon={Flame} label="Streak" value={week.current} unit={week.current === 1 ? ' day' : ' days'} acc={SERIES[1]}
              viz={<WeekDots days={d.activity.slice(-7)} />} />
          </div>
        </div>
      </section>

      <div className="dsh-grid">
        <Card className="c-8" title="Score over time" sub="Overall score per finished interview. Click a point to open it."
          action={<button className="dsh-link" onClick={() => go('rounds')}>By round <ChevronRight size={13} style={{ verticalAlign: -2 }} /></button>}>
          <Lines
            data={tl.map((t, i) => ({ ...t, label: `#${d.timeline.length - tl.length + i + 1}` }))}
            series={[{ key: 'overall', label: 'Overall', color: SERIES[0] }, { key: 'coding', label: 'Coding', color: SERIES[1] }]}
            mark={d.pass_mark} markLabel={`pass ${Math.round(d.pass_mark)}`}
            xLabel={(t, i, full) => (full ? `${fmtDate(t.date)} · ${t.role}` : t.label)}
            onPoint={(t) => onReplay(t.id)} ariaLabel="Overall score per interview"
          />
          <div className="legend" style={{ marginTop: 10 }}>
            <span><i style={{ background: SERIES[0] }} />Overall</span><span><i style={{ background: SERIES[1] }} />Coding</span>
          </div>
        </Card>
        <Card className="c-4" title="Skill shape" sub="Latest against your average"
          action={<button className="dsh-link" onClick={() => go('skills')}>Details <ChevronRight size={13} style={{ verticalAlign: -2 }} /></button>}>
          {d.radar.length ? <Radar axes={d.radar} size={250} /> : <Empty>Finish an interview to see your skill shape.</Empty>}
        </Card>
      </div>

      <div className="dsh-grid">
        <Card className="c-5" title="Weak topics" sub="Lowest latest score first"
          action={<button className="dsh-link" onClick={() => go('practice')}>See all <ChevronRight size={13} style={{ verticalAlign: -2 }} /></button>}>
          {d.weak_topics.length ? d.weak_topics.slice(0, 4).map((w, i) => {
            const c = scoreColor(w.latest ?? 0, d.pass_mark)
            return (
              <div key={w.topic} className="lrow topic-row">
                <span className="topic-n" style={{ '--acc': SERIES[i % SERIES.length] }}>{i + 1}</span>
                <div className="topic-main">
                  <span className="topic-name">{w.topic}</span>
                  <Meter value={Math.max(3, w.latest ?? 0)} color={c} />
                </div>
                <span className="score-pill" style={{ '--acc': c }}>{w.latest == null ? '–' : Math.round(w.latest)}</span>
                <button className="dbtn sm" onClick={() => onPractice(w.topic)}>Practice</button>
              </div>
            )
          }) : <Empty icon={CircleCheck} title="No weak topics">Nothing came up weak in your finished interviews.</Empty>}
        </Card>
        <Card className="c-4" title="This week" sub={week.this_week >= week.weekly_goal ? `Goal met: ${week.this_week} interviews (goal ${week.weekly_goal})` : `${week.this_week} of ${week.weekly_goal} interviews`}>
          <WeekGoal done={week.this_week} goal={week.weekly_goal} current={week.current} best={week.best} />
          <div style={{ marginTop: 16 }}>
            <Heatmap days={d.activity} />
          </div>
          <div className="legend" style={{ marginTop: 10, justifyContent: 'space-between' }}>
            <span>12 weeks</span><span>{d.activity.reduce((a, x) => a + x.count, 0)} interviews</span>
          </div>
        </Card>
        <Card className="c-3 stack" title="Latest" sub={d.history[0] ? fmtAgo(d.history[0].completed_at || d.history[0].created_at) : ''}>
          {d.history.slice(0, 4).map(h => (
            <button key={h.id} className="lrow" onClick={() => onReplay(h.id)}
              style={{ width: '100%', background: 'none', border: 0, borderBottom: '1px solid var(--d-line)', color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
              <span className="l" style={{ gap: 12 }}>
                <MiniRing value={h.status === 'completed' ? h.overall : 0} size={36} stroke={3.5} color={h.status === 'completed' ? scoreColor(h.overall, d.pass_mark) : '#6E6E78'}>
                  {h.status === 'completed' ? Math.round(h.overall) : '…'}
                </MiniRing>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.role || 'Interview'}</span>
                  <small style={{ color: 'var(--d-dim)', fontSize: '0.74rem' }}>{fmtAgo(h.completed_at || h.created_at)}</small>
                </span>
              </span>
              <ChevronRight size={15} color="#75757f" />
            </button>
          ))}
          <button className="dsh-link" style={{ marginTop: 8 }} onClick={() => go('history')}>All interviews <ChevronRight size={13} style={{ verticalAlign: -2 }} /></button>
        </Card>
      </div>
    </div>
  )
}

function WeekGoal({ done, goal, current, best }) {
  const met = done >= goal
  return (
    <div className="week-goal" role="img" aria-label={`${done} of ${goal} interviews this week`}>
      <MiniRing value={Math.min(done, goal)} max={goal || 1} size={84} stroke={8} color={met ? OK : SERIES[0]}>
        <b>{done}</b><small>/{goal}</small>
      </MiniRing>
      <div>
        <b style={{ color: met ? OK : 'var(--d-text)' }}>{met ? 'Weekly goal met' : `${goal - done} to go this week`}</b>
        <p>Streak {current || 0} day{current === 1 ? '' : 's'}{best ? ` · best ${best}` : ''}</p>
      </div>
    </div>
  )
}

function HeroStat({ icon: Icon, label, value, unit, acc, viz }) {
  return (
    <div className="hero-stat" style={{ '--acc': acc }}>
      <div>
        <span className="kpi-note"><Icon size={13} /> {label}</span>
        <b><Num value={Math.round(value || 0)} />{unit && <small>{unit}</small>}</b>
      </div>
      <div className="hero-viz">{viz}</div>
    </div>
  )
}

function WeekDots({ days }) {
  return (
    <div className="week-dots" aria-hidden="true">
      {days.map((x, i) => <i key={x.date || i} className={x.count > 0 ? 'on' : ''} style={{ animationDelay: `calc(var(--d, 0ms) + ${260 + i * 50}ms)` }} />)}
    </div>
  )
}


/* ── Rounds ───────────────────────────────────────────────── */

function Rounds({ d, onReplay }) {
  const [focus, setFocus] = useState(null)
  const shown = focus ? d.rounds.filter(r => r.key === focus) : d.rounds.filter(r => r.history.length)
  const series = (shown.length ? shown : d.rounds).map(r => ({ key: r.key, label: r.label, color: ROUND_COLORS[r.key] }))
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        {d.rounds.map(r => (
          <button key={r.key} type="button" className="dsh-card rnd c-4"
            onClick={() => setFocus(focus === r.key ? null : r.key)} aria-pressed={focus === r.key}
            style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', borderColor: focus === r.key ? '#5c5c66' : undefined }}>
            <div className="rnd-h"><span>{r.label}</span>{r.history.length ? <Delta value={r.delta} /> : <span className="chip">no data</span>}</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
              <div className="rnd-v">{r.last == null ? '–' : Math.round(r.last)}<small> / 100</small></div>
              <Spark values={r.history} color={ROUND_COLORS[r.key]} />
            </div>
            <div className="kpi-note">best {r.best == null ? '–' : Math.round(r.best)} · {r.history.length} attempt{r.history.length === 1 ? '' : 's'}</div>
          </button>
        ))}
      </div>
      <Card title={focus ? d.rounds.find(r => r.key === focus)?.label + ' over time' : 'Every round over time'}
        sub="Tap a round above to isolate it. Click the chart to open that interview."
        action={focus && <button className="dsh-link" onClick={() => setFocus(null)}>Show all</button>}>
        <Lines data={d.timeline.map((t, i) => ({ ...t, label: `#${i + 1}` }))} series={series} area={series.length === 1}
          mark={d.pass_mark} markLabel={`pass ${Math.round(d.pass_mark)}`} height={280}
          xLabel={(t, i, full) => (full ? `${fmtDate(t.date)} · ${t.role}` : t.label)}
          onPoint={(t) => onReplay(t.id)} ariaLabel="Round scores per interview" />
        <div className="legend" style={{ marginTop: 12 }}>
          {series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
        </div>
      </Card>
    </div>
  )
}

/* ── Skills + voice ───────────────────────────────────────── */

function Skills({ d }) {
  const v = d.voice
  const voiceRows = [
    { label: 'Confidence', value: v.confidence, unit: '/100', max: 100, hint: 'How steady and sure you sounded.' },
    { label: 'Pace', value: v.pace_wpm, unit: ' wpm', max: 200, hint: '120–160 words a minute is easy to follow.' },
    { label: 'Filler words', value: v.fillers, unit: ' per answer', max: 15, hint: 'Um, uh, like. Fewer is better.', invert: true },
    { label: 'Pitch variation', value: v.pitch_variation, unit: '', max: 100, hint: 'A flat voice sounds unsure; some movement helps.' },
    { label: 'Pauses', value: v.pauses, unit: '', max: 1, hint: 'Share of the answer spent silent.', invert: true },
  ]
  const best = [...d.radar].sort((a, b) => b.latest - a.latest)
  return (
    <div className="dsh-grid">
      <Card className="c-7" title="Skill radar" sub="Latest interview (blue) against your average (dashed violet)">
        {d.radar.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(160px, 220px)', gap: 20, alignItems: 'center' }} className="radar-split">
            <Radar axes={d.radar} size={300} />
            <div>
              {best.map(a => (
                <div key={a.skill} className="lrow">
                  <span className="l"><span>{a.skill}</span></span>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <b>{Math.round(a.latest)}</b><Delta value={a.latest - a.average} digits={0} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : <Empty>Finish an interview to see your skill shape.</Empty>}
      </Card>
      <Card className="c-5" title="Voice" sub={v.samples ? `From ${v.samples} recorded answer${v.samples === 1 ? '' : 's'}` : 'From your spoken answers'}>
        {v.samples ? voiceRows.map(r => (
          <div key={r.label} style={{ padding: '10px 0', borderBottom: '1px solid var(--d-line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '0.86rem' }}>
              <span>{r.label}</span><b>{r.value == null ? '–' : (r.max === 1 ? Math.round(r.value * 100) + '%' : Math.round(r.value) + r.unit)}</b>
            </div>
            <div style={{ margin: '8px 0 6px' }}><Meter value={r.value ?? 0} max={r.max} /></div>
            <div className="kpi-note">{r.hint}</div>
          </div>
        )) : (
          <Empty icon={Mic} title="No voice data yet">
            {v.latest_confidence ? `Your last confidence score was ${Math.round(v.latest_confidence)}. ` : ''}
            Answer the spoken questions out loud with your microphone on, and pace, fillers and pauses will show up here.
          </Empty>
        )}
      </Card>
    </div>
  )
}

/* ── Practice ─────────────────────────────────────────────── */

function Practice({ d, onPractice, navigate }) {
  const [open, setOpen] = useState(d.weak_topics[0]?.topic || null)
  const latestDone = d.history.find(h => h.status === 'completed')
  if (!d.weak_topics.length) return <Card><Empty icon={CircleCheck} title="Nothing to fix right now">No topic came up weak in your finished interviews.</Empty></Card>
  return (
    <div className="dsh-grid">
      <Card className="c-5" title="Weak topics" sub="Lowest latest score first">
        {d.weak_topics.map(w => (
          <button key={w.topic} type="button" className="lrow" onClick={() => setOpen(w.topic)} aria-pressed={open === w.topic}
            style={{ width: '100%', background: open === w.topic ? 'rgba(255,255,255,0.03)' : 'none', border: 0, borderBottom: '1px solid var(--d-line)', color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left', padding: '12px 8px', borderRadius: 10 }}>
            <span className="l"><span>{w.topic}</span></span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {w.trend != null && Math.round(w.trend) !== 0 && <Delta value={w.trend} digits={0} />}
              <b style={{ width: 28, textAlign: 'right' }}>{w.latest == null ? '–' : Math.round(w.latest)}</b>
            </span>
          </button>
        ))}
      </Card>
      <div className="c-7">
        {d.weak_topics.filter(w => w.topic === open).map(w => (
          <Card key={w.topic} title={w.topic} sub={`Came up weak in ${w.weak_count} interview${w.weak_count === 1 ? '' : 's'}`}
            action={<button className="dbtn pri" onClick={() => onPractice(w.topic)}><Play size={13} fill="currentColor" /> Practice</button>}>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 16 }}>
              <Stat label="Latest" value={w.latest == null ? '–' : Math.round(w.latest)} />
              <Stat label="First" value={w.first == null ? '–' : Math.round(w.first)} />
              <Stat label="Change" value={w.trend == null ? '–' : (w.trend > 0 ? '+' : '') + Math.round(w.trend)} />
            </div>
            {w.missed_keywords.length > 0 && (
              <>
                <h3 style={{ fontSize: '0.86rem', fontWeight: 600, marginBottom: 8 }}>Ideas you missed</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
                  {w.missed_keywords.map(k => <span key={k} className="chip">{k}</span>)}
                </div>
              </>
            )}
            {w.sample_questions.length > 0 && (
              <>
                <h3 style={{ fontSize: '0.86rem', fontWeight: 600, marginBottom: 6 }}>Questions you found hard</h3>
                {w.sample_questions.map((q, i) => <p key={i} className="lrow" style={{ color: 'var(--d-muted)' }}>{q}</p>)}
              </>
            )}
            {latestDone && (
              <button className="dbtn" style={{ marginTop: 16 }} onClick={() => navigate(`/roadmap/${latestDone.id}`)}><BookOpen size={14} /> Open your study roadmap</button>
            )}
          </Card>
        ))}
      </div>
    </div>
  )
}

const Stat = ({ label, value }) => (
  <div><div className="kpi-note">{label}</div><div style={{ fontSize: '1.5rem', fontWeight: 600, letterSpacing: '-0.03em' }}>{value}</div></div>
)

/* ── History ──────────────────────────────────────────────── */

function HistoryView({ d, onReplay, filter }) {
  const [status, setStatus] = useState('all')
  const rows = useMemo(() => d.history.filter(h =>
    (status === 'all' || (status === 'passed' ? h.passed : status === 'open' ? h.status !== 'completed' : h.passed === false)) &&
    (!filter || (h.role || '').toLowerCase().includes(filter.toLowerCase()))
  ), [d.history, status, filter])
  const bars = d.timeline.slice(-20).map((t, i) => ({ label: fmtDate(t.date), value: Math.round(t.overall), tip: t.role, id: t.id }))
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card title="Scores by interview" sub="The hatched bar is your best. Click a bar to open it.">
        <Bars data={bars} height={200} onBar={(b) => onReplay(b.id)} ariaLabel="Overall score per interview" />
      </Card>
      <Card title="All interviews" sub={`${rows.length} shown`}
        action={<div className="seg" role="group" aria-label="Filter">
          {[['all', 'All'], ['passed', 'Passed'], ['failed', 'Below pass'], ['open', 'Unfinished']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}>{l}</button>
          ))}
        </div>}>
        {rows.length ? (
          <div className="dtable-wrap">
            <table className="dtable">
              <thead><tr><th>Date</th><th>Role</th><th>Status</th><th className="num">Answered</th><th className="num">Score</th><th>Weak topics</th><th /></tr></thead>
              <tbody>
                {rows.map(h => (
                  <tr key={h.id} className="click" tabIndex={0} onClick={() => onReplay(h.id)} onKeyDown={e => e.key === 'Enter' && onReplay(h.id)}>
                    <td className="muted">{fmtDate(h.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                    <td>{h.role || '–'}</td>
                    <td>{h.status !== 'completed' ? <span className="chip"><Clock3 size={11} /> unfinished</span> : h.passed ? <span className="chip up"><CircleCheck size={11} /> passed</span> : <span className="chip down"><CircleX size={11} /> below pass</span>}</td>
                    <td className="num">{h.answered}</td>
                    <td className="num"><b>{h.status === 'completed' ? Math.round(h.overall) : '–'}</b></td>
                    <td className="muted" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.weak_topics.join(', ') || '–'}</td>
                    <td><ChevronRight size={15} color="#75757f" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No interviews match this filter.</Empty>}
      </Card>
    </div>
  )
}

/* ── Replay drawer: answer by answer ──────────────────────── */

function ReplayDrawer({ id, onClose, navigate }) {
  const [s, setS] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    if (!id) return
    setS(null); setErr(null)
    interviewAPI.getSession(id).then(setS).catch(e => setErr(e.message))
  }, [id])
  const answers = s?.answers || []
  const done = s?.status === 'completed'
  return (
    <Drawer open={!!id} onClose={onClose} label="Interview replay">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
        <div>
          <h2>{s?.job_role || 'Interview'}</h2>
          <div className="kpi-note" style={{ marginTop: 4 }}>{s ? fmtDate(s.created_at, { day: 'numeric', month: 'long', year: 'numeric' }) : ' '}</div>
        </div>
        <button className="dbtn sm" onClick={onClose}>Close</button>
      </div>
      {err ? <Empty title="Couldn’t open this interview">{err}</Empty> : !s ? (
        <div style={{ display: 'grid', gap: 10 }}>{[0, 1, 2, 3].map(i => <div key={i} className="dsk" style={{ height: 70 }} />)}</div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
            {done
              ? <button className="dbtn pri" onClick={() => navigate(`/results/${id}`)}>Full results <ArrowRight size={14} /></button>
              : <button className="dbtn pri" onClick={() => navigate(`/interview/${id}`)}>Resume interview <ArrowRight size={14} /></button>}
            {done && <button className="dbtn" onClick={() => navigate(`/roadmap/${id}`)}><BookOpen size={14} /> Roadmap</button>}
          </div>
          <h3 style={{ fontSize: '0.9rem', fontWeight: 600, marginBottom: 8 }}>Answer by answer</h3>
          {answers.length ? answers.map((a, i) => {
            const sc = a.composite_score ?? a.score
            const ok = a.is_correct === true || (a.is_correct == null && sc != null && sc >= 6)
            return (
              <details key={i} className="lrow" style={{ display: 'block' }}>
                <summary style={{ display: 'flex', justifyContent: 'space-between', gap: 10, cursor: 'pointer', listStyle: 'none' }}>
                  <span className="l" style={{ minWidth: 0 }}>
                    <i style={{ background: a.is_correct == null && sc == null ? '#6E6E78' : ok ? OK : '#FF7A6E' }} />
                    <span>{a.question_text || `Question ${i + 1}`}</span>
                  </span>
                  <b>{sc == null ? '' : a.is_correct != null ? (a.is_correct ? 'Correct' : 'Wrong') : `${Math.round(sc * 10) / 10}/10`}</b>
                </summary>
                <div style={{ color: 'var(--d-muted)', fontSize: '0.84rem', padding: '10px 0 4px 16px', whiteSpace: 'pre-wrap' }}>
                  {a.answer_text || a.selected_option || <i>No answer given</i>}
                </div>
              </details>
            )
          }) : <Empty>No answers recorded for this interview.</Empty>}
        </>
      )}
    </Drawer>
  )
}
