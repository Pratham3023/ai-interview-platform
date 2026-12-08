import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, ClipboardList, Trophy, Gauge, Target, Activity, Radar as RadarIcon, TrendingUp, History, Plus, FileText, ArrowRight } from 'lucide-react'
import { Tilt, CountUp } from '../components/Motion'
import { Reveal, Stagger, StaggerItem } from '../components/Reveal'
import { dashboardAPI } from '../services/api'
import { useAuth } from '../context/AuthContext'
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer,
  AreaChart, Area, XAxis, Tooltip,
} from 'recharts'
import toast from 'react-hot-toast'
import { verdictLine } from '../components/Marks'

const fmtDate = (d) =>
  new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function Dashboard() {
  const { user }   = useAuth()
  const navigate   = useNavigate()
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    dashboardAPI.getDashboard()
      .then(setData)
      .catch(e => toast.error(e.message))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="page-wrapper dash" aria-busy="true">
      <div className="skeleton margin-b-8" style={{ height: 34, width: 260 }} />
      <div className="skeleton margin-b-8" style={{ height: 96 }} />
      <div className="grid-2">
        <div className="skeleton" style={{ height: 260 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    </div>
  )

  const sessions    = data?.all_sessions || []
  const latest      = data?.latest_session
  const topicScores = latest?.topic_scores || {}
  const radarData   = Object.entries(topicScores).map(([topic, score]) => ({
    topic: topic.slice(0, 12), score: Math.round(score),
  }))
  const historyData = sessions.slice(0, 10).reverse().map((s, i) => ({
    attempt: i + 1, score: Math.round(s.overall_score),
  }))

  const figures = [
    { label: 'Interviews taken', value: data?.total_sessions || 0, icon: ClipboardList },
    { label: 'Best score',       value: Math.round(data?.best_score || 0), icon: Trophy },
    { label: 'Average score',    value: Math.round(data?.average_score || 0), icon: Gauge },
    { label: 'Weak topics now',  value: latest?.weak_topics?.length || 0, icon: Target },
  ]
  const firstName = user?.full_name?.split(' ')[0]

  return (
    <>
    <div className="page-wrapper dash">
      <div className="flex-between page-head" style={{ flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
        <div>
          <h1>{firstName ? `Hello, ${firstName}` : 'Your dashboard'}</h1>
          <p>
            {sessions.length
              ? 'How your mock interviews have gone so far.'
              : 'You haven’t taken a mock interview yet.'}
          </p>
        </div>
        <Link to="/upload" className="btn btn-primary btn-arrow"><Plus size={16} /> New interview</Link>
      </div>

      {sessions.length === 0 ? (
        <Reveal className="sheet glass empty-hero" style={{ maxWidth: 820 }}>
          <div className="empty-orb" aria-hidden="true">
            <div className="empty-orb-cube">
              <span><FileText size={26} strokeWidth={1.5} /></span><span /><span /><span /><span /><span />
            </div>
          </div>
          <div>
            <h2 style={{ marginBottom: 10 }}>Start with your resume</h2>
            <p style={{ marginBottom: 24, maxWidth: '52ch' }}>
              Upload a PDF and pick the role you’re preparing for. You’ll answer 37 questions
              and get a marked report with a study plan at the end.
            </p>
            <Link to="/upload" className="btn btn-primary btn-arrow">Upload resume <ArrowRight size={16} /></Link>
          </div>
        </Reveal>
      ) : (
        <>
          <Stagger className="figures has-cards margin-b-8" gap={0.07}>
            {figures.map(f => {
              const Icon = f.icon
              return (
                <StaggerItem key={f.label} style={{ display: 'flex' }}>
                  <Tilt className="figure" max={6} style={{ flex: 1 }}>
                    <div className="figure-head">
                      <div className="label">{f.label}</div>
                      <span className="icon-chip"><Icon size={16} strokeWidth={1.75} /></span>
                    </div>
                    <CountUp value={f.value} className="figure-value" style={{ display: 'block' }} />
                  </Tilt>
                </StaggerItem>
              )
            })}
          </Stagger>

          <div className="grid-7-5 margin-b-8">
            {latest && (
              <Reveal className="sheet glass">
                <div className="section-header">
                  <h2 className="section-title"><Activity size={17} /> Latest interview</h2>
                  <Link to={`/results/${latest.session_id}`} className="btn btn-secondary btn-sm">View report</Link>
                </div>
                <p className="voice" style={{ fontSize: '1.25rem', lineHeight: 1.3, marginBottom: 20, maxWidth: '30ch' }}>
                  {verdictLine(latest.overall_score)}
                </p>
                <div style={{ display: 'flex', gap: 28, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <div>
                    <CountUp value={Math.round(latest.overall_score)} className="figure-value" style={{ fontSize: '3rem', lineHeight: 1, display: 'block' }} />
                    <div className="label">out of 100</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div style={{ fontWeight: 600 }}>{latest.job_role}</div>
                    <div className="text-secondary" style={{ fontSize: '0.92rem' }}>{fmtDate(latest.created_at)}</div>
                  </div>
                </div>
                {latest.weak_topics?.length > 0 && (
                  <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
                    <div className="label" style={{ marginBottom: 8 }}>Work on next</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {latest.weak_topics.slice(0, 3).map(t => <span key={t} className="hl">{t}</span>)}
                    </div>
                  </div>
                )}
              </Reveal>
            )}

            {radarData.length > 0 && (
              <Reveal className="sheet glass" delay={0.08}>
                <h2 className="section-title margin-b-4"><RadarIcon size={17} /> Scores by topic</h2>
                <ResponsiveContainer width="100%" height={230}>
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="#30333A" />
                    <PolarAngleAxis dataKey="topic" tick={{ fill: '#A3A3AD', fontSize: 12 }} />
                    <Radar name="Score" dataKey="score" stroke="#ECECF1" strokeWidth={2} fill="#D4D4DA" fillOpacity={0.22} />
                  </RadarChart>
                </ResponsiveContainer>
              </Reveal>
            )}
          </div>

          {historyData.length > 1 && (
            <Reveal className="sheet glass margin-b-8">
              <h2 className="section-title margin-b-4"><TrendingUp size={17} /> Score over time</h2>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={historyData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <XAxis
                    dataKey="attempt"
                    tick={{ fill: '#7C7C86', fontSize: 12 }}
                    axisLine={{ stroke: '#30333A' }}
                    tickLine={false}
                    tickFormatter={(v) => `#${v}`}
                  />
                  <Tooltip
                    contentStyle={{ background: '#181A1F', border: '1px solid #30333A', borderRadius: 8, fontSize: 13, color: '#F5F5F4' }}
                    itemStyle={{ color: '#fff' }}
                    labelFormatter={(v) => `Interview ${v}`}
                  />
                  <Area
                    type="linear" dataKey="score" stroke="#ECECF1" fill="#D4D4DA" fillOpacity={0.1} strokeWidth={2}
                    dot={{ r: 3, fill: '#ECECF1', strokeWidth: 0 }}
                    activeDot={{ r: 6, fill: '#F4F4F6', stroke: '#000000', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </Reveal>
          )}

          <Reveal className="sheet glass">
            <div className="section-header">
              <h2 className="section-title"><History size={17} /> All interviews</h2>
              <span className="label">{sessions.length} total</span>
            </div>
            <div className="history-head" aria-hidden="true">
              <span>Role</span><span>Date</span><span>Status</span><span style={{ textAlign: 'right' }}>Score</span><span />
            </div>
            <div className="rows">
              {sessions.slice(0, 8).map(s => (
                <button
                  key={s.session_id}
                  type="button"
                  className="row history-row"
                  onClick={() => navigate(`/results/${s.session_id}`)}
                >
                  <span style={{ fontWeight: 600 }}>{s.job_role}</span>
                  <span className="text-secondary">{fmtDate(s.created_at)}</span>
                  <span>
                    <span className={`badge ${s.status === 'completed' ? 'badge-success' : 'badge-warning'}`}>
                      {s.status === 'completed' ? 'Completed' : 'In progress'}
                    </span>
                  </span>
                  <span className="tabular" style={{ textAlign: 'right', fontWeight: 650 }}>{Math.round(s.overall_score)}</span>
                  <ChevronRight size={16} className="text-muted" />
                </button>
              ))}
            </div>
          </Reveal>
        </>
      )}
    </div>
    </>
  )
}
