/*
 * Sample insights for a candidate who has not finished an interview yet, so
 * every panel shows what it will look like. The dashboard labels it clearly
 * as sample data; nothing here is saved or sent anywhere.
 */

const ROUNDS = [
  ['aptitude_mcq', 'Aptitude'], ['role_mcq', 'Role knowledge'], ['adaptive', 'Follow-ups'],
  ['coding', 'Coding'], ['communication', 'Communication'], ['confidence', 'Confidence'],
]

// a gentle upward story with a dip, so trends and deltas read clearly
const CURVES = {
  overall:       [38, 44, 41, 52, 57, 55, 63, 68],
  aptitude_mcq:  [50, 55, 60, 58, 65, 70, 72, 78],
  role_mcq:      [35, 42, 40, 51, 55, 60, 62, 66],
  adaptive:      [30, 36, 33, 45, 50, 48, 58, 61],
  coding:        [25, 40, 35, 50, 60, 55, 70, 75],
  communication: [45, 48, 52, 55, 54, 60, 64, 67],
  confidence:    [40, 46, 44, 52, 58, 57, 62, 70],
}

export function sampleInsights(name = '') {
  const now = Date.now()
  const day = 86400000
  const dates = [40, 35, 29, 22, 16, 10, 5, 1].map(d => new Date(now - d * day).toISOString())
  const roles = ['Backend Developer', 'Backend Developer', 'Software Engineer', 'Backend Developer', 'Software Engineer', 'Backend Developer', 'Backend Developer', 'Software Engineer']
  const timeline = dates.map((date, i) => ({
    id: `sample-${i}`, date, role: roles[i], overall: CURVES.overall[i],
    ...Object.fromEntries(ROUNDS.map(([k]) => [k, CURVES[k][i]])),
  }))
  const rounds = ROUNDS.map(([key, label]) => {
    const h = CURVES[key]
    return { key, label, last: h[h.length - 1], delta: h[h.length - 1] - h[h.length - 2], best: Math.max(...h), history: h }
  })
  const activity = []
  for (let i = 83; i >= 0; i--) {
    const d = new Date(now - i * day)
    const hit = [1, 5, 10, 16, 22, 29, 35, 40, 3, 12, 19].includes(i)
    activity.push({ date: d.toISOString().slice(0, 10), count: hit ? (i % 3 === 0 ? 2 : 1) : 0 })
  }
  const history = timeline.slice().reverse().map((t, i) => ({
    id: t.id, role: t.role, status: 'completed', created_at: t.date, completed_at: t.date, overall: t.overall,
    answered: 36 + (i % 3), weak_topics: i % 2 ? ['DBMS', 'System design'] : ['Algorithms', 'Networking'], passed: t.overall >= 60,
  }))
  return {
    sample: true,
    user: { name, email: '', joined: dates[0] },
    pass_mark: 60,
    readiness: { score: 64, previous: 54, based_on: 3, target: 70 },
    totals: { interviews: 8, completed: 8, in_progress: 0, best: 68, average: 52.3 },
    rounds, timeline,
    radar: [
      { skill: 'Keywords', latest: 72, average: 58 }, { skill: 'Voice', latest: 70, average: 55 },
      { skill: 'Coding', latest: 75, average: 51 }, { skill: 'Communication', latest: 67, average: 56 },
      { skill: 'Depth', latest: 61, average: 46 }, { skill: 'Aptitude', latest: 78, average: 63 },
    ],
    voice: { samples: 24, confidence: 68, pace_wpm: 138, fillers: 3.2, pitch_variation: 54, pauses: 0.14, latest_confidence: 70 },
    weak_topics: [
      { topic: 'System design', weak_count: 5, latest: 41, first: 28, trend: 13, missed_keywords: ['load balancer', 'caching', 'sharding', 'CAP theorem'], sample_questions: ['How would you design a URL shortener that handles 10k writes a second?', 'Where would you add a cache in a read-heavy API, and how would you invalidate it?'] },
      { topic: 'DBMS', weak_count: 4, latest: 48, first: 35, trend: 13, missed_keywords: ['normalization', 'index', 'isolation level'], sample_questions: ['Explain the difference between a clustered and a non-clustered index.'] },
      { topic: 'Networking', weak_count: 3, latest: 52, first: 50, trend: 2, missed_keywords: ['TCP handshake', 'DNS', 'TLS'], sample_questions: ['What happens between typing a URL and the page rendering?'] },
      { topic: 'Algorithms', weak_count: 2, latest: 58, first: 40, trend: 18, missed_keywords: ['time complexity', 'two pointers'], sample_questions: ['Find the longest substring without repeating characters.'] },
    ],
    streak: { current: 3, best: 5, this_week: 2, weekly_goal: 3 },
    activity, history,
  }
}
