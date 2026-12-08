import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  LayoutGrid, Users, BookOpenText, Code2, Activity, Trophy, Settings2, UserCheck, ClipboardList,
  Gauge, BadgeCheck, RotateCcw, Download, Printer, Plus, Pencil, Trash2, ShieldCheck, ShieldOff, Ban, CircleCheck,
  ArrowUpDown, ChevronLeft, ChevronRight, Cpu, TimerReset, AlertTriangle, RefreshCw, Save,
} from 'lucide-react'
import Shell, { Card, Kpi, Empty, Skeleton, Drawer, downloadCSV, fmtDate, fmtAgo } from '../dash/Shell'
import { Bars, Donut, SegBar, Meter, SERIES, OK, ERR } from '../dash/charts'
import { adminAPI } from '../services/api'
import { useAuth } from '../context/AuthContext'

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, group: 'Monitor' },
  { id: 'coding', label: 'Coding monitor', icon: Code2, group: 'Monitor' },
  { id: 'ai', label: 'AI health', icon: Activity, group: 'Monitor' },
  { id: 'users', label: 'Users', icon: Users, group: 'Manage' },
  { id: 'questions', label: 'Question bank', icon: BookOpenText, group: 'Manage' },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy, group: 'Manage' },
  { id: 'settings', label: 'Settings', icon: Settings2, group: 'Configure' },
]
const TITLES = {
  overview: ['Platform overview', 'Who is practising, where they stop and how they score.'],
  users: ['Users', 'Search, inspect and manage accounts.'],
  questions: ['Question bank', 'Every question, how often it is asked and how hard it plays.'],
  coding: ['Coding monitor', 'Runs from the coding round: verdicts, languages and common failures.'],
  ai: ['AI health', 'Gemini calls since the server started.'],
  leaderboard: ['Leaderboard', 'Best finished interview per candidate.'],
  settings: ['Settings', 'Timers, thresholds and switches. Changes apply to new questions at once.'],
}

/** Fetch helper: data, error, loading and a reload function. */
function useLoad(fn, deps) {
  const [state, set] = useState({ data: null, error: null, loading: true })
  const load = useCallback(() => {
    set(s => ({ ...s, loading: true, error: null }))
    return fn().then(data => set({ data, error: null, loading: false })).catch(e => set(s => ({ ...s, error: e.message, loading: false })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { load() }, [load])
  return { ...state, reload: load, setData: (d) => set(s => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) }
}

function Failed({ error, reload }) {
  return <Card><Empty icon={AlertTriangle} title="Couldn’t load this section" action={<button className="dbtn" onClick={reload}><RefreshCw size={14} /> Try again</button>}>{error}</Empty></Card>
}

export default function AdminDashboard() {
  const { section: raw } = useParams()
  const section = NAV.some(n => n.id === raw) ? raw : 'overview'
  const navigate = useNavigate()
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const go = (id) => { setQuery(''); setSubmitted(''); navigate(id === 'overview' ? '/admin' : `/admin/${id}`) }
  const [title, sub] = TITLES[section]
  const searchable = section === 'users' || section === 'questions' || section === 'leaderboard'

  return (
    <Shell
      variant="admin" status={<StatusStrip />}
      nav={NAV} active={section} onNav={go} home="/"
      title={section === 'overview' ? `Hello, ${(user?.full_name || 'admin').split(' ')[0]}` : title}
      subtitle={sub}
      search={{
        value: query, onChange: (v) => { setQuery(v); if (searchable) setSubmitted(v) },
        onSubmit: (v) => { if (!searchable) { go('users'); setTimeout(() => { setQuery(v); setSubmitted(v) }, 0) } else setSubmitted(v) },
        placeholder: section === 'questions' ? 'Search questions…' : 'Search people by name or email…',
        label: 'Search',
      }}
      viewKey={section}
    >
      {section === 'overview' && <Overview go={go} />}
      {section === 'users' && <UsersView q={submitted} me={user} navigate={navigate} />}
      {section === 'questions' && <QuestionsView q={submitted} />}
      {section === 'coding' && <CodingView />}
      {section === 'ai' && <AiView />}
      {section === 'leaderboard' && <LeaderboardView q={submitted} />}
      {section === 'settings' && <SettingsView />}
    </Shell>
  )
}

/* ── Live status strip (admin only) ───────────────────────── */

function StatusStrip() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    const pull = () => Promise.all([adminAPI.aiHealth(), adminAPI.overview(7)])
      .then(([ai, ov]) => alive && setS({ ai, ov })).catch(() => {})
    pull()
    const t = setInterval(() => { if (document.visibilityState === 'visible') pull() }, 30000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  const ai = s?.ai
  const aiState = !ai ? ['', 'checking AI'] : !ai.configured ? ['down', 'AI key missing'] : !ai.enabled ? ['warn', 'AI turned off'] : ai.totals.calls && ai.success_rate < 80 ? ['down', 'AI degraded'] : ['', 'AI healthy']
  return (
    <div className="dsh-status" role="status">
      <span className={'live ' + aiState[0]}><i />{aiState[1]}{ai?.p50_ms ? ` · ${(ai.p50_ms / 1000).toFixed(1)}s p50` : ''}</span>
      <span><b>{s ? s.ov.kpis.interviews_today : '–'}</b> interviews today</span>
      <span><b>{s ? s.ov.kpis.active_users_7d : '–'}</b> active this week</span>
      <span><b>{s ? s.ov.kpis.suspended : '–'}</b> suspended</span>
      <span style={{ marginLeft: 'auto' }}>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
    </div>
  )
}

/* ── Overview ─────────────────────────────────────────────── */

const rel = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : cur ? null : 0)

function Overview({ go }) {
  const [days, setDays] = useState(30)
  const { data: d, error, reload } = useLoad(() => adminAPI.overview(days), [days])
  const [metric, setMetric] = useState('started')
  const [phase, setPhase] = useState(null)
  if (error) return <Failed error={error} reload={reload} />
  if (!d) return <Skeleton />
  const k = d.kpis, cur = d.window.current, prev = d.window.previous
  const perDay = d.per_day.map(p => ({
    label: new Date(p.date).toLocaleDateString(undefined, days > 14 ? { day: 'numeric', month: 'short' } : { weekday: 'short' }),
    value: metric === 'avg' ? (p.avg_score ?? 0) : p[metric],
    tip: `${fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${p.started} started, ${p.completed} finished`,
  }))
  const funnel = d.funnel
  const funnelParts = funnel.map((f, i) => ({ label: f.label, value: f.stopped_here, color: f.phase === 'done' ? OK : SERIES[i % SERIES.length] }))
  funnelParts[funnelParts.length - 1].value = funnel[funnel.length - 1].reached

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        <div className="c-3"><Kpi icon={Users} label="Users" value={k.total_users} delta={rel(cur.new_users, prev.new_users)} deltaSuffix="%" note={`${cur.new_users} new in ${days}d`} onClick={() => go('users')} /></div>
        <div className="c-3"><Kpi icon={UserCheck} label="Active this week" value={k.active_users_7d} note={`${k.total_users ? Math.round((k.active_users_7d / k.total_users) * 100) : 0}% of users`} /></div>
        <div className="c-3"><Kpi icon={ClipboardList} label="Interviews" value={cur.interviews} delta={rel(cur.interviews, prev.interviews)} deltaSuffix="%" note={`${k.interviews_today} today`} /></div>
        <div className="c-3"><Kpi icon={Gauge} label="Average score" value={Math.round(cur.avg_score)} unit="/100" delta={cur.avg_score - prev.avg_score} note={`pass rate ${Math.round(cur.pass_rate)}%`} /></div>
      </div>

      <div className="dsh-grid">
        <Card className="c-8" title="Interviews per day" sub={`Last ${days} days. The hatched bar is the busiest day.`}
          action={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <div className="seg" role="group" aria-label="Metric">
              {[['started', 'Started'], ['completed', 'Finished'], ['avg', 'Avg score']].map(([id, l]) => <button key={id} aria-pressed={metric === id} onClick={() => setMetric(id)}>{l}</button>)}
            </div>
            <div className="seg" role="group" aria-label="Range">
              {[7, 30, 90].map(n => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n}d</button>)}
            </div>
          </div>}>
          <Bars data={perDay} height={250} format={(v) => Math.round(v)} ariaLabel="Interviews per day" />
        </Card>
        <Card className="c-4" title="Completion" sub={`${k.completed_total} of ${k.interviews_total} interviews finished`}>
          <div style={{ display: 'grid', placeItems: 'center', gap: 14 }}>
            <Donut size={180} center={`${Math.round(k.completion_rate)}%`} sub="finished"
              data={[{ label: 'Finished', value: k.completed_total, color: SERIES[0] }, { label: 'Unfinished', value: k.interviews_total - k.completed_total, color: '#2F2F36' }]} />
            <div className="legend" style={{ justifyContent: 'center' }}>
              <span><i style={{ background: SERIES[0] }} />Finished <b>{k.completed_total}</b></span>
              <span><i style={{ background: '#2F2F36' }} />Unfinished <b>{k.interviews_total - k.completed_total}</b></span>
            </div>
          </div>
        </Card>
      </div>

      <div className="dsh-grid">
        <Card className="c-7" title="Where candidates stop" sub="Each interview counted once, at the round it ended. Tap a segment.">
          <SegBar parts={funnelParts} picked={phase} onPick={setPhase} />
          <div style={{ marginTop: 16 }}>
            {funnel.map((f, i) => (
              <div key={f.phase} className="lrow" style={{ opacity: phase == null || phase === i ? 1 : 0.4, transition: 'opacity 140ms' }}>
                <span className="l"><i style={{ background: funnelParts[i].color }} /><span>{f.label}</span></span>
                <span style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: '0.82rem' }}>
                  <span className="kpi-note">reached {f.reached}</span>
                  <b style={{ width: 90, textAlign: 'right' }}>{f.phase === 'done' ? `${f.reached} finished` : `${f.stopped_here} stopped`}</b>
                </span>
              </div>
            ))}
          </div>
        </Card>
        <Card className="c-5" title="Average by round" sub="Finished interviews">
          <Bars palette data={d.rounds.map(r => ({ label: r.label, value: r.avg }))} height={200} format={(v) => Math.round(v)} highlight={d.rounds.reduce((b, r, i, a) => (r.avg < a[b].avg ? i : b), 0)} ariaLabel="Average score by round" />
          <div className="kpi-note" style={{ marginTop: 6 }}>The bold label marks the weakest round across the platform.</div>
        </Card>
      </div>

      <div className="dsh-grid">
        <Card className="c-4" title="Score distribution">
          <Bars data={d.score_distribution.map((s, i, a) => ({ label: s.range.split('-')[0], value: s.count, tip: `${s.range} points`, color: SCORE_RAMP[Math.round(i * (SCORE_RAMP.length - 1) / Math.max(1, a.length - 1))] }))} height={180} ariaLabel="Score distribution" />
        </Card>
        <Card className="c-4" title="Weakest topics" sub="How often a topic came up weak">
          {d.weak_topics.slice(0, 6).map(w => {
            const max = d.weak_topics[0]?.count || 1
            return (
              <div key={w.topic} className="lrow">
                <span className="l" style={{ flex: 1 }}><span>{w.topic}</span></span>
                <div style={{ width: 80 }}><Meter value={w.count} max={max} /></div>
                <b style={{ width: 26, textAlign: 'right' }}>{w.count}</b>
              </div>
            )
          })}
          {!d.weak_topics.length && <Empty>No weak topics recorded yet.</Empty>}
        </Card>
        <Card className="c-4" title="Target roles">
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <Donut size={130} thickness={16} sub="interviews" data={d.roles.slice(0, 5).map((r, i) => ({ label: r.role, value: r.count, color: SERIES[i] }))} />
            <div style={{ flex: 1, minWidth: 140 }}>
              {d.roles.slice(0, 5).map((r, i) => (
                <div key={r.role} className="lrow"><span className="l"><i style={{ background: SERIES[i] }} /><span>{r.role}</span></span><b>{r.count}</b></div>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}

/* ── Users ────────────────────────────────────────────────── */

const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?'

function UsersView({ q, me, navigate }) {
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('last_active')
  const { data, error, reload } = useLoad(() => adminAPI.users({ q, role, status, sort }), [q, role, status, sort])
  const [open, setOpen] = useState(null)
  if (error) return <Failed error={error} reload={reload} />
  const rows = data?.users || []
  const th = (key, label, cls) => (
    <th className={cls}><button onClick={() => setSort(key)} aria-label={`Sort by ${label}`}>{label}{sort === key ? <ArrowUpDown size={11} /> : null}</button></th>
  )
  return (
    <>
      <Card title={data ? `${data.shown} of ${data.total} people` : 'People'}
        action={<div className="dfilters">
          <select className="dselect" value={role} onChange={e => setRole(e.target.value)} aria-label="Role">
            <option value="">Every role</option><option value="user">Candidates</option><option value="admin">Admins</option>
          </select>
          <select className="dselect" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option>
          </select>
          <button className="dbtn sm" disabled={!rows.length} onClick={() => downloadCSV('users.csv', rows, [
            { label: 'Name', key: 'full_name' }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role' },
            { label: 'Active', key: 'is_active' }, { label: 'Interviews', key: 'sessions' }, { label: 'Finished', key: 'completed' },
            { label: 'Best', key: 'best' }, { label: 'Average', key: 'avg' }, { label: 'Joined', key: 'created_at' }, { label: 'Last active', key: 'last_active' },
          ])}><Download size={13} /> CSV</button>
        </div>}>
        {!data ? <div className="dsk" style={{ height: 300 }} /> : rows.length ? (
          <div className="dtable-wrap">
            <table className="dtable">
              <thead><tr>{th('name', 'Person')}<th>Role</th><th>Status</th>{th('sessions', 'Interviews', 'num')}{th('best', 'Best', 'num')}{th('avg', 'Average', 'num')}{th('last_active', 'Last active')}{th('joined', 'Joined')}</tr></thead>
              <tbody>
                {rows.map(u => (
                  <tr key={u.id} className="click" tabIndex={0} onClick={() => setOpen(u.id)} onKeyDown={e => e.key === 'Enter' && setOpen(u.id)}>
                    <td><div className="who"><span className="av">{initials(u.full_name)}</span><div style={{ minWidth: 0 }}><b>{u.full_name}</b><small>{u.email}</small></div></div></td>
                    <td>{u.role === 'admin' ? <span className="chip solid"><ShieldCheck size={11} /> admin</span> : <span className="muted">candidate</span>}</td>
                    <td>{u.is_active ? <span className="chip up">active</span> : <span className="chip down">suspended</span>}</td>
                    <td className="num">{u.sessions}<span className="muted"> / {u.completed}</span></td>
                    <td className="num"><b>{u.completed ? Math.round(u.best) : '–'}</b></td>
                    <td className="num">{u.completed ? Math.round(u.avg) : '–'}</td>
                    <td className="muted">{fmtAgo(u.last_active || u.last_login)}</td>
                    <td className="muted">{fmtDate(u.created_at, { day: 'numeric', month: 'short', year: '2-digit' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No one matches">{q ? `Nobody’s name or email contains “${q}”.` : 'Try a different filter.'}</Empty>}
      </Card>
      <UserDrawer id={open} me={me} onClose={() => setOpen(null)} onChanged={reload} />
    </>
  )
}

function UserDrawer({ id, me, onClose, onChanged }) {
  const [u, setU] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const load = useCallback(() => {
    if (!id) return
    setErr(null)
    adminAPI.user(id).then(setU).catch(e => setErr(e.message))
  }, [id])
  useEffect(() => { setU(null); setResetOpen(false); setConfirm(''); load() }, [load])
  const self = u && me && u.id === me.id
  const nSess = Array.isArray(u?.sessions) ? u.sessions.length : (u?.sessions || 0)
  const patch = async (body, msg) => {
    setBusy(true)
    try { await adminAPI.updateUser(u.id, body); toast.success(msg); load(); onChanged() }
    catch (e) { toast.error(e.message) }
    finally { setBusy(false) }
  }
  const reset = async () => {
    setBusy(true)
    try {
      const r = await adminAPI.resetUser(u.id, confirm)
      toast.success(`Removed ${r.deleted.sessions} interview${r.deleted.sessions === 1 ? '' : 's'}`)
      setResetOpen(false); setConfirm(''); load(); onChanged()
    } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Drawer open={!!id} onClose={onClose} label="Person details">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
        <div className="who"><span className="av" style={{ width: 44, height: 44, fontSize: 14 }}>{initials(u?.full_name)}</span>
          <div style={{ minWidth: 0 }}><h2>{u?.full_name || ' '}</h2><small style={{ color: 'var(--d-dim)' }}>{u?.email}</small></div></div>
        <button className="dbtn sm" onClick={onClose}>Close</button>
      </div>
      {err ? <Empty title="Couldn’t load this person">{err}</Empty> : !u ? <div className="dsk" style={{ height: 320 }} /> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {u.role === 'admin' ? <span className="chip solid">admin{u.role_source === 'env' ? ' (from ADMIN_EMAILS)' : ''}</span> : <span className="chip">candidate</span>}
            {u.is_active ? <span className="chip up">active</span> : <span className="chip down">suspended</span>}
            <span className="chip">joined {fmtDate(u.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            <span className="chip">last seen {fmtAgo(u.last_active || u.last_login)}</span>
          </div>
          <div className="dsh-grid" style={{ gap: 10 }}>
            {[['Interviews', nSess], ['Finished', u.completed], ['Best', u.completed ? Math.round(u.best) : '–'], ['Average', u.completed ? Math.round(u.avg) : '–']].map(([l, v]) => (
              <div key={l} className="dsh-card c-3" style={{ padding: 12 }}><div className="kpi-note">{l}</div><div style={{ fontSize: '1.3rem', fontWeight: 600 }}>{v}</div></div>
            ))}
          </div>
          <Card title="Interviews" sub="Newest first">
            <SessionList rows={Array.isArray(u.sessions) ? u.sessions : []} />
          </Card>
          {u.weak_topics?.length > 0 && (
            <Card title="Weak topics">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{u.weak_topics.map(w => <span key={w.topic} className="chip">{w.topic} · {w.count}</span>)}</div>
            </Card>
          )}
          <Card title="Actions" sub={self ? 'You can’t suspend or demote your own account.' : undefined}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {u.is_active
                ? <button className="dbtn danger" disabled={busy || self} onClick={() => patch({ is_active: false }, 'Account suspended')}><Ban size={14} /> Suspend</button>
                : <button className="dbtn" disabled={busy} onClick={() => patch({ is_active: true }, 'Account restored')}><CircleCheck size={14} /> Restore access</button>}
              {u.role === 'admin'
                ? <button className="dbtn" disabled={busy || self || u.role_source === 'env'} onClick={() => patch({ role: 'user' }, 'Admin rights removed')}><ShieldOff size={14} /> Remove admin</button>
                : <button className="dbtn" disabled={busy} onClick={() => patch({ role: 'admin' }, 'Made an admin')}><ShieldCheck size={14} /> Make admin</button>}
              <button className="dbtn danger" disabled={busy} onClick={() => setResetOpen(v => !v)}><TimerReset size={14} /> Reset progress</button>
            </div>
            {resetOpen && (
              <div style={{ marginTop: 14, padding: 14, borderRadius: 14, border: '1px solid rgba(255,122,110,0.35)', background: 'rgba(255,122,110,0.06)' }}>
                <p style={{ fontSize: '0.84rem', marginBottom: 10 }}>This deletes all of {u.full_name.split(' ')[0]}’s interviews, feedback and roadmaps. It can’t be undone. Type <b>{u.email}</b> to confirm.</p>
                <label className="dfield"><span>Email</span>
                  <input className="dinput" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} />
                </label>
                <button className="dbtn danger" style={{ marginTop: 10 }} disabled={busy || confirm.trim().toLowerCase() !== u.email.toLowerCase()} onClick={reset}>
                  <Trash2 size={14} /> Delete {nSess} interview{nSess === 1 ? '' : 's'}
                </button>
              </div>
            )}
          </Card>
        </div>
      )}
    </Drawer>
  )
}

function SessionList({ rows }) {
  if (!rows.length) return <Empty>No interviews yet.</Empty>
  return rows.slice(0, 12).map(s => (
    <div key={s.id} className="lrow" style={{ alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0 }}>
        <div>{s.job_role || 'Interview'}</div>
        <div className="kpi-note">{fmtDate(s.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}{s.stopped_at ? ` · stopped at ${s.stopped_at}` : ''}</div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
          {Object.entries(s.rounds || {}).map(([k, v]) => <span key={k} className="chip" style={{ height: 20, fontSize: '0.7rem' }}>{k.replace('_mcq', '').replace('adaptive', 'follow-ups')} {Math.round(v)}</span>)}
        </div>
      </div>
      <b>{s.status === 'completed' ? Math.round(s.overall) : '…'}</b>
    </div>
  ))
}

/* ── Question bank ────────────────────────────────────────── */

const TYPES = { aptitude_mcq: 'Aptitude MCQ', role_mcq: 'Role MCQ', technical: 'Open answer', coding: 'Coding', intro: 'Intro' }
const DIFF_COLOR = { easy: OK, medium: '#F5B94F', hard: ERR }
const SCORE_RAMP = ['#FF7A6E', '#FF9466', '#F5B94F', '#B7D36B', '#5BD38A']

function QuestionsView({ q }) {
  const [f, setF] = useState({ type: '', difficulty: '', topic: '', flag: '', page: 1 })
  const set = (k, v) => setF(s => ({ ...s, [k]: v, page: k === 'page' ? v : 1 }))
  useEffect(() => { setF(s => ({ ...s, page: 1 })) }, [q])
  const { data, error, reload } = useLoad(() => adminAPI.questions({ q, ...f, page_size: 20 }), [q, f])
  const [edit, setEdit] = useState(null)
  if (error) return <Failed error={error} reload={reload} />
  const facets = data?.facets
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {facets && (
        <div className="dsh-grid">
          <Card className="c-4" title="By difficulty" sub="Tap to filter">
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <Donut size={130} thickness={16} sub="questions"
                picked={['easy', 'medium', 'hard'].indexOf(f.difficulty) >= 0 ? ['easy', 'medium', 'hard'].indexOf(f.difficulty) : undefined}
                onPick={(dd) => set('difficulty', f.difficulty === dd.key ? '' : dd.key)}
                data={['easy', 'medium', 'hard'].map(k => ({ key: k, label: k, value: facets.difficulties[k] || 0, color: DIFF_COLOR[k] }))} />
              <div style={{ flex: 1 }}>
                {['easy', 'medium', 'hard'].map(k => <div key={k} className="lrow"><span className="l"><i style={{ background: DIFF_COLOR[k] }} /><span style={{ textTransform: 'capitalize' }}>{k}</span></span><b>{facets.difficulties[k] || 0}</b></div>)}
              </div>
            </div>
          </Card>
          <Card className="c-5" title="By type">
            <SegBar parts={Object.entries(facets.types).map(([k, v], i) => ({ label: TYPES[k] || k, value: v, key: k, color: SERIES[i] }))}
              picked={Object.keys(facets.types).indexOf(f.type) >= 0 ? Object.keys(facets.types).indexOf(f.type) : null}
              onPick={(i) => set('type', i == null ? '' : Object.keys(facets.types)[i])} />
          </Card>
          <Card className="c-3" title="Difficulty flags" sub="From real answers">
            <button type="button" className="lrow" onClick={() => set('flag', f.flag === 'too_hard' ? '' : 'too_hard')} aria-pressed={f.flag === 'too_hard'}
              style={{ width: '100%', background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              <span className="l"><i style={{ background: ERR }} /><span>Plays too hard</span></span><b>{facets.flags.too_hard || 0}</b>
            </button>
            <button type="button" className="lrow" onClick={() => set('flag', f.flag === 'too_easy' ? '' : 'too_easy')} aria-pressed={f.flag === 'too_easy'}
              style={{ width: '100%', background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              <span className="l"><i style={{ background: OK }} /><span>Plays too easy</span></span><b>{facets.flags.too_easy || 0}</b>
            </button>
          </Card>
        </div>
      )}
      <Card title={data ? `${data.total} question${data.total === 1 ? '' : 's'}` : 'Questions'}
        action={<div className="dfilters">
          <select className="dselect" value={f.type} onChange={e => set('type', e.target.value)} aria-label="Type">
            <option value="">Every type</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="dselect" value={f.difficulty} onChange={e => set('difficulty', e.target.value)} aria-label="Difficulty">
            <option value="">Any difficulty</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
          <select className="dselect" value={f.topic} onChange={e => set('topic', e.target.value)} aria-label="Topic" style={{ maxWidth: 190 }}>
            <option value="">Every topic</option>{(facets?.topics || []).map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="dbtn sm pri" onClick={() => setEdit({})}><Plus size={13} /> New question</button>
        </div>}>
        {!data ? <div className="dsk" style={{ height: 360 }} /> : data.questions.length ? (
          <>
            <div className="dtable-wrap">
              <table className="dtable">
                <thead><tr><th>Question</th><th>Topic</th><th>Type</th><th>Difficulty</th><th className="num">Asked</th><th className="num">Success</th><th /></tr></thead>
                <tbody>
                  {data.questions.map(x => (
                    <tr key={x.id} className="click" tabIndex={0} onClick={() => setEdit(x)} onKeyDown={e => e.key === 'Enter' && setEdit(x)}>
                      <td style={{ maxWidth: 420 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.question}</div>{x.custom && <span className="chip" style={{ height: 18, fontSize: '0.68rem', marginTop: 4 }}>custom</span>}</td>
                      <td className="muted">{x.topic}</td>
                      <td className="muted">{TYPES[x.type] || x.type}</td>
                      <td><span className="chip" style={{ textTransform: 'capitalize' }}>{x.difficulty}</span>{x.flag && <span className={'chip ' + (x.flag === 'too_hard' ? 'down' : 'up')} style={{ marginLeft: 4 }}>{x.flag === 'too_hard' ? 'too hard' : 'too easy'}</span>}</td>
                      <td className="num">{x.asked || 0}</td>
                      <td className="num">{x.success_rate == null ? '–' : `${Math.round(x.success_rate)}%`}</td>
                      <td><Pencil size={14} color="#75757f" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 10 }}>
              <span className="kpi-note">Page {data.page} of {pages}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="dbtn sm" disabled={data.page <= 1} onClick={() => set('page', data.page - 1)} aria-label="Previous page"><ChevronLeft size={14} /></button>
                <button className="dbtn sm" disabled={data.page >= pages} onClick={() => set('page', data.page + 1)} aria-label="Next page"><ChevronRight size={14} /></button>
              </div>
            </div>
          </>
        ) : <Empty title="No questions match">Clear a filter or change the search.</Empty>}
      </Card>
      <QuestionDrawer q={edit} topics={facets?.topics || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />
    </div>
  )
}

function QuestionDrawer({ q, topics, onClose, onSaved }) {
  const isNew = q && !q.id
  const [f, setF] = useState({})
  const [busy, setBusy] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  const [errors, setErrors] = useState({})
  useEffect(() => {
    if (!q) return
    setAskDelete(false); setErrors({})
    setF({
      question: q.question || '', topic: q.topic || '', subtopic: q.subtopic || '', difficulty: q.difficulty || 'medium',
      type: q.type && q.type !== 'intro' ? q.type : 'technical', role_category: q.role_category || 'general',
      options: (q.options || []).join('\n'), correct_option: q.correct_option || '',
      expected_keywords: (q.expected_keywords || []).join(', '), ideal_answer: q.ideal_answer || '', tags: (q.tags || []).join(', '),
    })
  }, [q])
  const up = (k) => (e) => { setF(s => ({ ...s, [k]: e.target.value })); setErrors(s => ({ ...s, [k]: undefined })) }
  const mcq = f.type === 'aptitude_mcq' || f.type === 'role_mcq'
  const validate = () => {
    const e = {}
    if ((f.question || '').trim().length < 8) e.question = 'Write the full question (8 characters or more).'
    if ((f.topic || '').trim().length < 2) e.topic = 'Pick or type a topic.'
    if (mcq && f.options.split('\n').filter(s => s.trim()).length < 2) e.options = 'Multiple choice needs at least two options, one per line.'
    if (mcq && !f.correct_option.trim()) e.correct_option = 'Say which option is correct, for example B.'
    setErrors(e)
    return !Object.keys(e).length
  }
  const save = async () => {
    if (!validate()) return
    const body = {
      question: f.question.trim(), topic: f.topic.trim(), subtopic: f.subtopic.trim() || null, difficulty: f.difficulty, type: f.type,
      role_category: f.role_category.trim() || 'general',
      options: mcq ? f.options.split('\n').map(s => s.trim()).filter(Boolean) : [],
      correct_option: mcq ? f.correct_option.trim() : null,
      expected_keywords: f.expected_keywords.split(',').map(s => s.trim()).filter(Boolean),
      ideal_answer: f.ideal_answer.trim() || null,
      tags: f.tags.split(',').map(s => s.trim()).filter(Boolean),
    }
    setBusy(true)
    try {
      if (isNew) await adminAPI.createQuestion(body); else await adminAPI.updateQuestion(q.id, body)
      toast.success(isNew ? 'Question added' : 'Question saved'); onSaved()
    } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const del = async () => {
    setBusy(true)
    try { await adminAPI.deleteQuestion(q.id); toast.success('Question deleted'); onSaved() }
    catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const Err = ({ k }) => (errors[k] ? <small style={{ color: 'var(--d-err)', fontSize: '0.76rem' }}>{errors[k]}</small> : null)
  return (
    <Drawer open={!!q} onClose={onClose} label={isNew ? 'New question' : 'Edit question'}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
        <h2>{isNew ? 'New question' : 'Edit question'}</h2>
        <button className="dbtn sm" onClick={onClose}>Close</button>
      </div>
      {q && !isNew && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          <span className="chip">asked {q.asked || 0} times</span>
          {q.success_rate != null && <span className="chip">{Math.round(q.success_rate)}% answered well</span>}
          {q.flag && <span className={'chip ' + (q.flag === 'too_hard' ? 'down' : 'up')}>{q.flag === 'too_hard' ? 'plays too hard' : 'plays too easy'}</span>}
        </div>
      )}
      <form onSubmit={e => { e.preventDefault(); save() }} style={{ display: 'grid', gap: 12 }}>
        <label className="dfield"><span>Question</span><textarea className="dtext" value={f.question || ''} onChange={up('question')} onBlur={() => errors.question && validate()} /><Err k="question" /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="dfield"><span>Type</span>
            <select className="dselect" value={f.type || 'technical'} onChange={up('type')}>{Object.entries(TYPES).filter(([k]) => k !== 'intro').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="dfield"><span>Difficulty</span>
            <select className="dselect" value={f.difficulty || 'medium'} onChange={up('difficulty')}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>
          <label className="dfield"><span>Topic</span><input className="dinput" list="topic-list" value={f.topic || ''} onChange={up('topic')} /><Err k="topic" /></label>
          <label className="dfield"><span>Role category</span><input className="dinput" value={f.role_category || ''} onChange={up('role_category')} /></label>
        </div>
        <datalist id="topic-list">{topics.map(t => <option key={t} value={t} />)}</datalist>
        {mcq && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 10 }}>
            <label className="dfield"><span>Options, one per line</span><textarea className="dtext" value={f.options || ''} onChange={up('options')} placeholder={'A) …\nB) …'} /><Err k="options" /></label>
            <label className="dfield"><span>Correct</span><input className="dinput" value={f.correct_option || ''} onChange={up('correct_option')} placeholder="B" /><Err k="correct_option" /></label>
          </div>
        )}
        {!mcq && <label className="dfield"><span>Keywords a good answer mentions (comma separated)</span><input className="dinput" value={f.expected_keywords || ''} onChange={up('expected_keywords')} /></label>}
        {!mcq && <label className="dfield"><span>Ideal answer</span><textarea className="dtext" value={f.ideal_answer || ''} onChange={up('ideal_answer')} /></label>}
        <label className="dfield"><span>Tags (comma separated)</span><input className="dinput" value={f.tags || ''} onChange={up('tags')} /></label>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 6 }}>
          <button type="submit" className="dbtn pri" disabled={busy}><Save size={14} /> {isNew ? 'Add question' : 'Save changes'}</button>
          {!isNew && (askDelete
            ? <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span className="kpi-note">Delete for good?</span>
                <button type="button" className="dbtn danger" disabled={busy} onClick={del}><Trash2 size={14} /> Delete question</button>
                <button type="button" className="dbtn" onClick={() => setAskDelete(false)}>Keep</button></span>
            : <button type="button" className="dbtn danger" onClick={() => setAskDelete(true)}><Trash2 size={14} /> Delete</button>)}
        </div>
      </form>
    </Drawer>
  )
}

/* ── Coding monitor ───────────────────────────────────────── */

const VERDICT_COLOR = { Accepted: OK, 'Wrong Answer': ERR, 'Runtime Error': '#E8C37A', 'Compile Error': '#E8C37A', 'Time Limit': '#B392F0' }

function CodingView() {
  const { data: d, error, reload } = useLoad(() => adminAPI.coding(), [])
  const [open, setOpen] = useState(null)
  if (error) return <Failed error={error} reload={reload} />
  if (!d) return <Skeleton />
  if (!d.total) return <Card><Empty icon={Code2} title="No coding runs yet">Runs appear here once candidates reach the coding round.</Empty></Card>
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        <div className="c-4"><Kpi icon={Code2} label="Runs" value={d.total} note={`${d.languages.length} language${d.languages.length === 1 ? '' : 's'}`} /></div>
        <div className="c-4"><Kpi icon={BadgeCheck} label="Accepted" value={Math.round(d.accept_rate)} unit="%" note="all tests passed" /></div>
        <div className="c-4"><Kpi icon={Gauge} label="Average score" value={Math.round(d.avg_score * 10) / 10} unit="/10" /></div>
      </div>
      <div className="dsh-grid">
        <Card className="c-4" title="Verdicts">
          <div style={{ display: 'grid', placeItems: 'center', gap: 12 }}>
            <Donut size={170} sub="runs" data={d.verdicts.map((v, i) => ({ label: v.verdict, value: v.count, color: VERDICT_COLOR[v.verdict] || SERIES[i] }))} />
            <div className="legend" style={{ justifyContent: 'center' }}>{d.verdicts.map((v, i) => <span key={v.verdict}><i style={{ background: VERDICT_COLOR[v.verdict] || SERIES[i] }} />{v.verdict} <b>{v.count}</b></span>)}</div>
          </div>
        </Card>
        <Card className="c-4" title="Most common failures" sub="Numbers masked as #">
          {d.common_errors.length ? d.common_errors.slice(0, 7).map(e => (
            <div key={e.error} className="lrow"><span className="l" style={{ flex: 1 }}><span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>{e.error}</span></span><b>{e.count}</b></div>
          )) : <Empty>No failures recorded.</Empty>}
        </Card>
        <Card className="c-4" title="Languages">
          <Bars palette data={d.languages.map(l => ({ label: l.language, value: l.count }))} height={180} ariaLabel="Runs by language" />
        </Card>
      </div>
      <Card title="By question" sub="Lowest acceptance first">
        <div className="dtable-wrap">
          <table className="dtable">
            <thead><tr><th>Question</th><th className="num">Attempts</th><th>Accepted</th><th className="num">Avg score</th></tr></thead>
            <tbody>
              {[...d.questions].sort((a, b) => a.accept_rate - b.accept_rate).slice(0, 15).map((q, i) => (
                <tr key={q.question + i}>
                  <td style={{ maxWidth: 460 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.question}</div></td>
                  <td className="num">{q.attempts}</td>
                  <td><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ width: 90 }}><Meter value={q.accept_rate} tone={q.accept_rate >= 50 ? 'ok' : 'bad'} /></div><span className="muted">{Math.round(q.accept_rate)}%</span></div></td>
                  <td className="num">{Math.round(q.avg_score * 10) / 10}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Recent runs" sub="Click a run for its output">
        {d.recent.map((r, i) => (
          <div key={i} className="lrow" style={{ display: 'block' }}>
            <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}
              style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 10, background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left', padding: 0 }}>
              <span className="l" style={{ minWidth: 0 }}><i style={{ background: VERDICT_COLOR[r.verdict] || '#6E6E78' }} /><span>{r.question}</span></span>
              <span style={{ display: 'flex', gap: 10, alignItems: 'center', flex: 'none' }}>
                <span className="kpi-note">{r.passed}/{r.tests} tests · {r.seconds != null ? `${r.seconds}s` : ''} · {fmtAgo(r.at)}</span>
                <span className={'chip ' + (r.verdict === 'Accepted' ? 'up' : 'down')}>{r.verdict}</span>
              </span>
            </button>
            {open === i && (
              <pre style={{ marginTop: 10, padding: 12, borderRadius: 12, background: '#000', border: '1px solid var(--d-line)', fontFamily: 'var(--font-mono)', fontSize: '0.76rem', whiteSpace: 'pre-wrap', color: 'var(--d-muted)', maxHeight: 220, overflow: 'auto' }}>
                {r.stdout || '(no output)'}{r.stderr ? '\n\n' + r.stderr : ''}
              </pre>
            )}
          </div>
        ))}
      </Card>
    </div>
  )
}

/* ── AI health ────────────────────────────────────────────── */

function AiView() {
  const { data: d, error, reload } = useLoad(() => adminAPI.aiHealth(), [])
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload() }, 15000)
    return () => clearInterval(t)
  }, [auto, reload])
  if (error && !d) return <Failed error={error} reload={reload} />
  if (!d) return <Skeleton />
  const t = d.totals
  const state = !d.configured ? ['No API key', 'down'] : !d.enabled ? ['Turned off in settings', 'warn'] : t.calls && d.success_rate < 80 ? ['Degraded', 'down'] : ['Healthy', 'up']
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        <div className="c-3"><Kpi icon={Cpu} label={d.model} value={<span className={'chip ' + state[1]} style={{ fontSize: '0.9rem', height: 30, padding: '0 12px' }}>{state[0]}</span>} note={`since ${fmtAgo(d.since)}`} /></div>
        <div className="c-3"><Kpi icon={Activity} label="Calls" value={t.calls} note={`${t.errors} errors · ${t.fallbacks} empty`} /></div>
        <div className="c-3"><Kpi icon={BadgeCheck} label="Success rate" value={d.success_rate == null ? '–' : Math.round(d.success_rate)} unit={d.success_rate == null ? '' : '%'} /></div>
        <div className="c-3"><Kpi icon={Gauge} label="Latency" value={(d.p50_ms / 1000).toFixed(1)} unit="s p50" note={`p95 ${(d.p95_ms / 1000).toFixed(1)}s`} /></div>
      </div>
      <Card title="Last 60 minutes" sub="Calls per minute. Hover a bar for latency."
        action={<label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8rem', color: 'var(--d-muted)' }}>
          Live
          <button type="button" role="switch" aria-checked={auto} className="dswitch" onClick={() => setAuto(a => !a)} aria-label="Refresh every 15 seconds" />
        </label>}>
        <Bars data={d.timeline.map(m => ({ label: m.minute === 0 ? 'now' : `${m.minute}m`, value: m.ok + m.fallbacks + m.errors, tip: `${m.ok} ok · ${m.fallbacks} empty · ${m.errors} errors · ${m.avg_ms}ms avg` }))}
          highlight={d.timeline.length - 1} height={200} maxLabels={7} ariaLabel="AI calls per minute" />
      </Card>
      <Card title="Recent calls">
        {d.recent.length ? (
          <div className="dtable-wrap">
            <table className="dtable">
              <thead><tr><th>When</th><th>Result</th><th className="num">Time</th><th>Prompt</th><th>Note</th></tr></thead>
              <tbody>{d.recent.map((r, i) => (
                <tr key={i}>
                  <td className="muted">{fmtAgo(r.at)}</td>
                  <td><span className={'chip ' + (r.outcome === 'ok' ? 'up' : r.outcome === 'disabled' ? 'warn' : 'down')}>{r.outcome}</span></td>
                  <td className="num">{r.ms}ms</td>
                  <td className="muted" style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.prompt}</td>
                  <td className="muted" style={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.note || '–'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty icon={Activity} title="No calls yet">Calls show up here as candidates are graded and follow-ups are written.</Empty>}
      </Card>
    </div>
  )
}

/* ── Leaderboard ──────────────────────────────────────────── */

function LeaderboardView({ q }) {
  const [role, setRole] = useState('')
  const [days, setDays] = useState(0)
  const { data: d, error, reload } = useLoad(() => adminAPI.leaderboard({ role, days, limit: 100 }), [role, days])
  if (error) return <Failed error={error} reload={reload} />
  const rows = (d?.rows || []).filter(r => !q || r.name.toLowerCase().includes(q.toLowerCase()) || (r.email || '').toLowerCase().includes(q.toLowerCase()))
  const roundKeys = rows[0] ? Object.keys(rows[0].rounds || {}) : []
  const exportCSV = () => downloadCSV('leaderboard.csv', rows, [
    { label: 'Rank', key: 'rank' }, { label: 'Name', key: 'name' }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role' },
    { label: 'Best', key: 'best' }, ...roundKeys.map(k => ({ label: k, get: r => r.rounds?.[k] })), { label: 'Interviews', key: 'interviews' }, { label: 'Date', key: 'date' },
  ])
  return (
    <Card className="print-area" title="Top candidates" sub={d ? `Pass mark ${Math.round(d.pass_mark)}${days ? ` · last ${days} days` : ''}` : ''}
      action={<div className="dfilters no-print">
        <select className="dselect" value={role} onChange={e => setRole(e.target.value)} aria-label="Role">
          <option value="">Every role</option>{(d?.roles || []).map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Period">
          {[[0, 'All time'], [30, '30d'], [7, '7d']].map(([n, l]) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{l}</button>)}
        </div>
        <button className="dbtn sm" disabled={!rows.length} onClick={exportCSV}><Download size={13} /> CSV</button>
        <button className="dbtn sm" disabled={!rows.length} onClick={() => window.print()}><Printer size={13} /> PDF</button>
      </div>}>
      {!d ? <div className="dsk" style={{ height: 320 }} /> : rows.length ? (
        <div className="dtable-wrap">
          <table className="dtable">
            <thead><tr><th className="num">#</th><th>Candidate</th><th>Role</th><th className="num">Best</th>{roundKeys.map(k => <th key={k} className="num">{k}</th>)}<th className="num">Interviews</th><th>Date</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.user_id + r.role}>
                  <td className="num">{r.rank <= 3 ? <span className="chip solid" style={{ minWidth: 26, justifyContent: 'center' }}>{r.rank}</span> : r.rank}</td>
                  <td><div className="who"><span className="av">{initials(r.name)}</span><div style={{ minWidth: 0 }}><b>{r.name}</b><small>{r.email}</small></div></div></td>
                  <td className="muted">{r.role}</td>
                  <td className="num"><b style={{ color: r.best >= d.pass_mark ? 'var(--d-ok)' : undefined }}>{Math.round(r.best)}</b></td>
                  {roundKeys.map(k => <td key={k} className="num muted">{r.rounds?.[k] == null ? '–' : Math.round(r.rounds[k])}</td>)}
                  <td className="num">{r.interviews}</td>
                  <td className="muted">{fmtDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty icon={Trophy} title="No finished interviews here">Try another role or a longer period.</Empty>}
    </Card>
  )
}

/* ── Settings ─────────────────────────────────────────────── */

const TIMER_ROWS = [['mcq', 'Multiple choice'], ['open', 'Open answer'], ['coding', 'Coding']]

function SettingsView() {
  const { data, error, reload, setData } = useLoad(() => adminAPI.settings(), [])
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [askReset, setAskReset] = useState(false)
  useEffect(() => { if (data) setDraft(JSON.parse(JSON.stringify(data.settings))) }, [data])
  if (error) return <Failed error={error} reload={reload} />
  if (!data || !draft) return <Skeleton rows={[0, 260, 200]} />
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings)
  const setTimer = (kind, diff, v) => setDraft(s => ({ ...s, timers: { ...s.timers, [kind]: { ...s.timers[kind], [diff]: v } } }))
  const save = async () => {
    setBusy(true)
    try {
      const norm = { ...draft, timers: Object.fromEntries(Object.entries(draft.timers).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).map(([d, v]) => [d, Number(v)]))])),
        thresholds: { weak: Number(draft.thresholds.weak), needs_improvement: Number(draft.thresholds.needs_improvement) }, pass_mark: Number(draft.pass_mark) }
      const r = await adminAPI.saveSettings(norm)
      setData(dd => ({ ...dd, settings: r.settings, updated_at: new Date().toISOString() }))
      toast.success('Settings saved')
    } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const resetAll = async () => {
    setBusy(true)
    try { const r = await adminAPI.resetSettings(); setData(dd => ({ ...dd, settings: r.settings })); setAskReset(false); toast.success('Back to defaults') }
    catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const def = data.defaults
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dsh-grid">
        <Card className="c-7" title="Time per question" sub="Minutes. Each section’s clock is the sum of its questions.">
          <div className="dtable-wrap">
            <table className="dtable">
              <thead><tr><th>Question type</th>{['easy', 'medium', 'hard'].map(d => <th key={d} style={{ textTransform: 'capitalize' }}>{d}</th>)}</tr></thead>
              <tbody>{TIMER_ROWS.map(([k, label]) => (
                <tr key={k}><td>{label}</td>{['easy', 'medium', 'hard'].map(d => (
                  <td key={d}><input className="dinput" type="number" min="0.25" max="120" step="0.25" style={{ width: 90 }}
                    aria-label={`${label}, ${d}, minutes`} value={draft.timers[k][d]} onChange={e => setTimer(k, d, e.target.value)} />
                    {Number(draft.timers[k][d]) !== def.timers[k][d] && <div className="kpi-note" style={{ marginTop: 4 }}>default {def.timers[k][d]}</div>}</td>
                ))}</tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
        <Card className="c-5" title="Scoring">
          <div style={{ display: 'grid', gap: 12 }}>
            <NumField label="Pass mark" hint="Score out of 100 that counts as a pass." value={draft.pass_mark} onChange={v => setDraft(s => ({ ...s, pass_mark: v }))} def={def.pass_mark} />
            <NumField label="Weak topic below" hint="Topics scoring under this are flagged as weak." value={draft.thresholds.weak} onChange={v => setDraft(s => ({ ...s, thresholds: { ...s.thresholds, weak: v } }))} def={def.thresholds.weak} />
            <NumField label="Needs work below" hint="Topics under this are marked ‘needs improvement’." value={draft.thresholds.needs_improvement} onChange={v => setDraft(s => ({ ...s, thresholds: { ...s.thresholds, needs_improvement: v } }))} def={def.thresholds.needs_improvement} />
          </div>
        </Card>
      </div>
      <Card title="Switches">
        <Toggle label="AI grading and follow-ups" hint="Off: answers are scored by keywords only and no Gemini calls are made." on={draft.ai_enabled} set={v => setDraft(s => ({ ...s, ai_enabled: v }))} />
        <Toggle label="New sign-ups" hint="Off: the register page refuses new accounts. Existing people can still sign in." on={draft.registrations_open} set={v => setDraft(s => ({ ...s, registrations_open: v }))} />
        <div className="lrow" style={{ alignItems: 'flex-start' }}>
          <div><div>Admins from the server’s ADMIN_EMAILS</div><div className="kpi-note">Change these in backend/.env. Others can be promoted from the Users section.</div></div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{data.admin_emails_from_env.map(e => <span key={e} className="chip">{e}</span>)}</div>
        </div>
      </Card>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', position: 'sticky', bottom: 14, zIndex: 5, padding: 12, borderRadius: 999, background: 'rgba(8,8,10,0.9)', border: '1px solid var(--d-line)', width: 'fit-content' }}>
        <button className="dbtn pri" disabled={!dirty || busy} onClick={save}><Save size={14} /> Save changes</button>
        <button className="dbtn" disabled={!dirty || busy} onClick={() => setDraft(JSON.parse(JSON.stringify(data.settings)))}>Discard</button>
        {askReset
          ? <><span className="kpi-note">Reset every setting?</span><button className="dbtn danger" disabled={busy} onClick={resetAll}><RotateCcw size={14} /> Reset to defaults</button><button className="dbtn" onClick={() => setAskReset(false)}>Keep</button></>
          : <button className="dbtn" disabled={busy} onClick={() => setAskReset(true)}><RotateCcw size={14} /> Defaults</button>}
        <span className="kpi-note" style={{ padding: '0 8px' }}>{dirty ? 'Unsaved changes' : data.updated_at ? `Saved ${fmtAgo(data.updated_at)}${data.updated_by ? ' by ' + data.updated_by : ''}` : 'Using defaults'}</span>
      </div>
    </div>
  )
}

function NumField({ label, hint, value, onChange, def }) {
  return (
    <label className="dfield">
      <span>{label}</span>
      <input className="dinput" type="number" min="0" max="100" step="1" value={value} onChange={e => onChange(e.target.value)} style={{ maxWidth: 140 }} />
      <small className="kpi-note">{hint}{Number(value) !== def ? ` Default ${def}.` : ''}</small>
    </label>
  )
}

function Toggle({ label, hint, on, set }) {
  return (
    <div className="lrow" style={{ alignItems: 'flex-start', gap: 16 }}>
      <div><div>{label}</div><div className="kpi-note">{hint}</div></div>
      <button type="button" role="switch" aria-checked={!!on} aria-label={label} className="dswitch" onClick={() => set(!on)} />
    </div>
  )
}
