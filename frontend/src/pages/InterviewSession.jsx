import React, { useState, useEffect, useRef, useCallback, memo } from 'react'
import { useParams, useLocation, useNavigate } from 'react-router-dom'
import {
  Mic, MicOff, Send, Code, CheckCircle, Volume2,
  ChevronRight, ChevronLeft, LayoutGrid, Brain, Terminal, Briefcase, Cpu
} from 'lucide-react'
import { interviewAPI, codingAPI, scoringAPI } from '../services/api'
import Editor from '@monaco-editor/react'
import toast from 'react-hot-toast'
import AudioWaveform from '../components/AudioWaveform'
import WavRecorder from '../utils/wavRecorder'
import SectionTimer, { useSectionTimer, clearSectionTimers } from '../components/SectionTimer'

// ── Constants ──────────────────────────────────────────────────────────────────

// Feature toggle for the coding round (2 auto-graded Python questions)
const ENABLE_CODING_PHASE = true

const DIFFICULTY_COLOR = { easy: 'var(--success)', medium: 'var(--warning)', hard: 'var(--danger)' }
const TYPE_BADGE = {
  aptitude_mcq: { label: 'Aptitude',       color: 'var(--brand-orange)', icon: Brain },
  role_mcq:     { label: 'Role Knowledge', color: 'var(--brand-amber)',  icon: Briefcase },
  technical:    { label: 'Technical',      color: 'var(--brand-jade)',   icon: Cpu },
  coding:       { label: 'Coding',         color: 'var(--success)',      icon: Code },
}
const PHASE_META = {
  aptitude_mcq: { label: 'Aptitude' },
  role_mcq:     { label: 'Role questions' },
  coding:       { label: 'Coding' },
  adaptive:     { label: 'Follow-ups' },
}
const SECTION_LABEL = {
  aptitude_mcq: 'General Aptitude',
  role_mcq:     'Role Knowledge',
  adaptive:     'Technical Deep-Dive',
  coding:       'Coding Challenge',
}

// Coding questions are graded by running Python test cases on the server,
// so Python is the only language offered for now.
const LANGUAGE_IDS = [
  { id: 71, name: 'Python',     lang: 'python'     },
]

function getLangName(langId) {
  return LANGUAGE_IDS.find(l => l.id === langId)?.lang || 'python'
}

const DEFAULT_CODE = '# Write your solution here\n'

// ── Draft saved in the browser, so a page refresh keeps the candidate's work ──
// { phase, currentQId, answers: {questionId: {selectedOption, answer, code, langId, codeResult}}, adaptiveDraft: {id, text} }
const draftKey = (sessionId) => `interview-draft:${sessionId}`
function readDraft(sessionId) {
  try { return JSON.parse(localStorage.getItem(draftKey(sessionId))) || null } catch { return null }
}

// ── Memoized Editor ────────────────────────────────────────────────────────────
const MemoizedEditor = memo(({ code, langId, onChange }) => (
  <div style={{ borderRadius: 6, overflow: 'hidden', marginBottom: 16, border: '1px solid var(--rule)' }}>
    <Editor height="320px" defaultLanguage="python"
      language={getLangName(langId)}
      value={code} onChange={onChange} theme="vs-dark"
      options={{ fontSize: 14, minimap: { enabled: false }, lineNumbers: 'on', scrollBeyondLastLine: false, fontFamily: 'var(--font-mono)' }} />
  </div>
))

// ── Main Component ─────────────────────────────────────────────────────────────

export default function InterviewSession() {
  const { sessionId } = useParams()
  const { state: routeState } = useLocation()
  const navigate = useNavigate()

  // All navigable questions from backend (Phase 1 + 2 + Coding)
  const [navigableQuestions, setNavigableQuestions] = useState(
    routeState?.allNavigableQuestions || []
  )
  const [currentQ, setCurrentQ]           = useState(routeState?.firstQuestion || null)
  const [sessionPhase, setSessionPhase]   = useState('aptitude_mcq')
  const [paletteOpen, setPaletteOpen]     = useState(true)
  const [sectionTimeLimits, setSectionTimeLimits] = useState(routeState?.sectionTimeLimits || {})

  // Local answer state keyed by question_id
  const [localAnswers, setLocalAnswers]   = useState(() => readDraft(sessionId)?.answers || {})
  // False until the page has re-synced with the server (after a refresh, or on first load).
  // The section timer and auto-submit stay off until then.
  const [restored, setRestored]           = useState(false)

  // Current question inputs
  const [selectedOption, setSelectedOption] = useState('')
  const [answer, setAnswer]               = useState('')
  const [code, setCode]                   = useState(routeState?.firstQuestion?.starter_code || '# Write your solution here\n')
  const [langId, setLangId]               = useState(71)
  const [codeResult, setCodeResult]       = useState(null)

  // Adaptive
  const [adaptiveQ, setAdaptiveQ]         = useState(null)
  const [adaptiveIdx, setAdaptiveIdx]     = useState(0)

  // UI
  const [activeTestCase, setActiveTestCase] = useState(0)
  const [submitting, setSubmitting]       = useState(false)
  const [runningCode, setRunningCode]     = useState(false)
  const [thinkingMsg, setThinkingMsg]     = useState('')
  const [isListening, setIsListening]     = useState(false)
  const recognitionRef = useRef(null)
  // Voice confidence: record spoken answers as WAV for the backend's Librosa analysis
  const recorderRef = useRef(null)
  const voiceUploadRef = useRef(null)   // pending upload promise for the current question
  const latestRef = useRef({})          // latest uploadVoice + question id for recognition callbacks
  const [voiceStatus, setVoiceStatus] = useState('')   // '', 'analyzing', 'done', 'skipped'

  // ── Block Browser Back Button ────────────────────────────────────────────────
  useEffect(() => {
    const handlePopState = () => {
      // Keep the router's history state (it holds the questions) so a reload still has it
      window.history.pushState(window.history.state, '', window.location.pathname)
      toast.error("Back navigation is disabled during the interview.")
    }
    window.history.pushState(window.history.state, '', window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // ── Resume: re-sync with the server on load (fresh start, refresh or direct link) ──
  // The server decides whether we're in MCQs, the deep-dive, coding or done.
  // Aptitude → Role happens only in the browser, so that choice comes from the saved draft.
  useEffect(() => {
    let cancelled = false
    interviewAPI.resumeSession(sessionId)
      .then(data => {
        if (cancelled) return
        if (data.status !== 'active') {
          localStorage.removeItem(draftKey(sessionId))
          navigate(`/results/${sessionId}`, { replace: true })
          return
        }
        const draft = readDraft(sessionId) || {}
        const answers = draft.answers || {}
        const qs = data.all_navigable_questions || []
        setNavigableQuestions(qs)
        setSectionTimeLimits(data.section_time_limits || {})
        setLocalAnswers(answers)

        let phase = draft.phase === 'role_mcq' ? 'role_mcq' : 'aptitude_mcq'
        if (data.phase === 'adaptive' && data.current_adaptive_question) phase = 'adaptive'
        else if (data.phase === 'coding') phase = 'coding'
        setSessionPhase(phase)

        if (phase === 'adaptive') {
          const q = data.current_adaptive_question
          setAdaptiveQ(q)
          setAdaptiveIdx(data.adaptive_index || 0)
          setCurrentQ(q)
          setPaletteOpen(false)
          setSelectedOption('')
          setAnswer(draft.adaptiveDraft?.id === q.id ? draft.adaptiveDraft.text || '' : '')
        } else {
          const inPhase = qs.filter(q => q.phase === phase)
          const q = inPhase.find(x => x.id === draft.currentQId) || inPhase[0]
          if (q) {
            const saved = answers[q.id] || {}
            setCurrentQ(q)
            setSelectedOption(saved.selectedOption || '')
            setAnswer(saved.answer || '')
            setCode(saved.code || q.starter_code || DEFAULT_CODE)
            setLangId(saved.langId || 71)
            setCodeResult(saved.codeResult || null)
          }
        }
        setRestored(true)
      })
      .catch(err => {
        if (cancelled) return
        if (routeState?.allNavigableQuestions?.length) {
          // Just started and the resume call failed: carry on with what /start returned.
          setRestored(true)
          return
        }
        toast.error(err.message || 'This interview can no longer be resumed.')
        navigate('/dashboard', { replace: true })
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // ── Keep a draft of every answer in the browser (debounced) ─────────────────
  useEffect(() => {
    if (!restored || !currentQ) return undefined
    const t = setTimeout(() => {
      const answers = { ...localAnswers }
      if (sessionPhase !== 'adaptive') {
        answers[currentQ.id] = { selectedOption, answer, code, langId, codeResult }
      }
      try {
        localStorage.setItem(draftKey(sessionId), JSON.stringify({
          phase: sessionPhase,
          currentQId: currentQ.id,
          answers,
          adaptiveDraft: sessionPhase === 'adaptive' ? { id: currentQ.id, text: answer } : null,
        }))
      } catch { /* storage full or blocked: the interview still works, just without the draft */ }
    }, 400)
    return () => clearTimeout(t)
  }, [restored, sessionId, sessionPhase, currentQ, localAnswers, selectedOption, answer, code, langId, codeResult])
  // ── Speech Recognition ───────────────────────────────────────────────────────

  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition
      const r = new SR()
      r.continuous = true
      r.interimResults = true
      r.onresult = (e) => {
        const t = Array.from(e.results).map(x => x[0].transcript).join('')
        setAnswer(t)
      }
      // The browser can end recognition on its own (e.g. after silence): stop the
      // recording too and send it for voice analysis.
      const ended = () => {
        setIsListening(false)
        if (recorderRef.current?.node) {
          recorderRef.current.stop()
          latestRef.current.uploadVoice?.(latestRef.current.questionId)
        }
      }
      r.onerror = ended
      r.onend   = ended
      recognitionRef.current = r
    }
    return () => recognitionRef.current?.stop()
  }, [])

  const getRecorder = () => {
    if (!recorderRef.current) recorderRef.current = new WavRecorder()
    return recorderRef.current
  }

  // Send the recording of the current deep-dive answer for voice analysis.
  const uploadVoice = (questionId) => {
    const rec = recorderRef.current
    if (!rec || rec.duration < 1.5 || !questionId) return null
    const wav = rec.toWav()
    if (!wav) return null
    setVoiceStatus('analyzing')
    const p = interviewAPI.voiceAnalysis(sessionId, questionId, wav)
      .then(r => setVoiceStatus(r?.analyzed ? 'done' : 'skipped'))
      .catch(err => { console.warn('Voice analysis failed:', err); setVoiceStatus('skipped') })
    voiceUploadRef.current = p
    return p
  }

  latestRef.current = { uploadVoice, questionId: currentQ?.id }

  const stopListening = () => {
    if (!isListening) return null
    recognitionRef.current?.stop()
    recorderRef.current?.stop()
    setIsListening(false)
    return uploadVoice(currentQ?.id)
  }

  // Wait for a pending voice upload so the answer is scored with it (max ~15s).
  const waitForVoice = async () => {
    const p = stopListening() || voiceUploadRef.current
    if (p) await Promise.race([p, new Promise(r => setTimeout(r, 15000))])
  }

  const toggleListening = async () => {
    if (!recognitionRef.current) return toast.error('Speech not supported')
    if (isListening) { stopListening(); return }
    recognitionRef.current.start()
    setIsListening(true)
    toast.success('Listening...')
    try {
      await getRecorder().start()
    } catch (err) {
      // Mic recording blocked or unavailable: dictation still works, just no voice score
      console.warn('Voice recording unavailable:', err)
    }
  }

  // New deep-dive question: start a fresh recording
  useEffect(() => {
    recorderRef.current?.reset()
    voiceUploadRef.current = null
    setVoiceStatus('')
  }, [currentQ?.id])

  useEffect(() => () => recorderRef.current?.reset(), [])

  const speakQuestion = (text) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.rate = 0.9
      window.speechSynthesis.speak(u)
    }
  }

  useEffect(() => {
    // Questions are read only when the candidate presses "Read aloud".
    // Stop any reading in progress when the question changes or the page closes.
    return () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel() }
  }, [currentQ?.id])

  // ── Save current answer to local map ─────────────────────────────────────────

  const saveCurrentAnswerLocally = useCallback(() => {
    if (!currentQ) return
    setLocalAnswers(prev => ({
      ...prev,
      [currentQ.id]: { selectedOption, answer, code, langId, codeResult }
    }))
  }, [currentQ, selectedOption, answer, code, langId, codeResult])

  // ── Navigate to a question ────────────────────────────────────────────────────

  const navigateToQuestion = useCallback((q) => {
    saveCurrentAnswerLocally()
    const saved = localAnswers[q.id]
    setSelectedOption(saved?.selectedOption || '')
    setAnswer(saved?.answer || '')
    setCode(saved?.code || q.starter_code || '# Write your solution here\n')
    setLangId(saved?.langId || 71)
    setCodeResult(saved?.codeResult || null)
    setActiveTestCase(0)
    setCurrentQ(q)
  }, [saveCurrentAnswerLocally, localAnswers])

  // ── Handlers ─────────────────────────────────────────────────────────────────

  const handleCodeChange = useCallback((v) => {
    setCode(v || '')
  }, [])

  const handleRunCode = async () => {
    setRunningCode(true)
    setCodeResult(null)
    try {
      const result = await codingAPI.submit({
        session_id: sessionId, question_id: currentQ.id,
        code, language_id: langId, stdin: '',
      })
      setCodeResult(result)
      setLocalAnswers(prev => ({
        ...prev,
        [currentQ.id]: { ...(prev[currentQ.id] || {}), code, langId, codeResult: result }
      }))
      toast.success(`Code executed: ${result.status}`)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setRunningCode(false)
    }
  }

  // ── Section transitions ───────────────────────────────────────────────────────

  const finishInterview = (msg = 'Interview complete! Computing scores...') => {
    clearSectionTimers(sessionId)
    localStorage.removeItem(draftKey(sessionId))
    toast.success(msg)
    scoringAPI.compute(sessionId).catch(e => console.warn('Pre-compute notice:', e))
    navigate(`/results/${sessionId}`)
  }

  const enterCodingSection = (msg) => {
    setSessionPhase('coding')
    setPaletteOpen(true)
    setAnswer('')
    const firstCQ = navigableQuestions.find(q => q.phase === 'coding')
    if (firstCQ) { setCurrentQ(firstCQ); setCode(firstCQ.starter_code || '# Write your solution here\n'); setCodeResult(null); setLangId(71) }
    toast.success(msg)
  }

  // Aptitude → Role Knowledge happens on the client; both MCQ sections are submitted together.
  const goToRoleSection = (timedOut = false) => {
    saveCurrentAnswerLocally()
    const firstRole = navigableQuestions.find(q => q.phase === 'role_mcq')
    setSessionPhase('role_mcq')
    if (firstRole) {
      const saved = localAnswers[firstRole.id]
      setSelectedOption(saved?.selectedOption || '')
      setCurrentQ(firstRole)
    }
    toast.success(timedOut ? "Time's up for General Aptitude. Now: Role Knowledge" : 'Now: Role Knowledge')
  }

  // Adaptive section ran out of time: keep a typed answer, skip the rest.
  const handleAdaptiveTimeout = async () => {
    setSubmitting(true)
    setThinkingMsg("Time's up. Saving your answer...")
    try {
      await waitForVoice()
      if (answer.trim() && adaptiveQ) {
        const resp = await interviewAPI.submitAnswer({
          session_id: sessionId, question_id: adaptiveQ.id,
          answer_text: answer, selected_option: null, language: 'python',
        })
        if (resp.session_complete) return finishInterview("Time's up! Computing scores...")
        if (resp.next_question?.phase === 'coding') return enterCodingSection("Time's up for the Deep-Dive. Now: Coding Challenge")
      }
      const resp = await interviewAPI.sectionTimeout({ session_id: sessionId, phase: 'adaptive' })
      if (resp.session_complete || !resp.next_question) return finishInterview("Time's up! Computing scores...")
      enterCodingSection("Time's up for the Deep-Dive. Now: Coding Challenge")
    } catch (err) {
      if (err.message && err.message.toLowerCase().includes('already completed')) return finishInterview()
      toast.error(err.message || 'Failed to end the section')
    } finally {
      setThinkingMsg('')
      setSubmitting(false)
    }
  }

  const handleSectionExpire = () => {
    if (submitting) return
    if (sessionPhase === 'aptitude_mcq') goToRoleSection(true)
    else if (sessionPhase === 'role_mcq') handleBatchSubmit('all_mcqs', true)
    else if (sessionPhase === 'adaptive') handleAdaptiveTimeout()
    else if (sessionPhase === 'coding') handleBatchSubmit('coding', true)
  }

  const sectionLimit = sectionTimeLimits[sessionPhase] || 0
  // No timer (and no auto-submit) until the page knows which section it is really in
  const timeRemaining = useSectionTimer(sessionId, sessionPhase, restored ? sectionLimit : 0, handleSectionExpire)

  // ── Batch submit ──────────────────────────────────────────────────────────────

  const handleBatchSubmit = async (phase, timedOut = false) => {
    saveCurrentAnswerLocally()

    const getPhaseAnswers = (p) => {
      const phaseQs = navigableQuestions.filter(q => q.phase === p)
      return phaseQs.map(q => {
        const saved = q.id === currentQ?.id
          ? { selectedOption, answer, code, langId, codeResult }
          : (localAnswers[q.id] || {})

        if (p === 'coding') {
          return { question_id: q.id, answer_text: saved.code || '', language: getLangName(saved.langId || 71) }
        }
        return { question_id: q.id, answer_text: '', selected_option: saved.selectedOption ? saved.selectedOption[0] : null }
      })
    }

    setSubmitting(true)
    if (timedOut) toast(`Time's up for ${SECTION_LABEL[sessionPhase] || 'this section'}. Submitting your answers.`)
    const msgs = phase === 'coding'
      ? ['Submitting code...', 'Running hidden tests...', 'Scoring...']
      : ['Submitting answers...', 'Evaluating...', 'Loading next phase...']
    let mi = 0
    setThinkingMsg(msgs[0])
    const iv = setInterval(() => { mi = (mi + 1) % msgs.length; setThinkingMsg(msgs[mi]) }, 2000)

    try {
      let resp;
      if (phase === 'all_mcqs') {
        await interviewAPI.submitBatchAnswers({ session_id: sessionId, phase: 'aptitude_mcq', answers: getPhaseAnswers('aptitude_mcq') })
        resp = await interviewAPI.submitBatchAnswers({ session_id: sessionId, phase: 'role_mcq', answers: getPhaseAnswers('role_mcq') })
      } else {
        resp = await interviewAPI.submitBatchAnswers({ session_id: sessionId, phase, answers: getPhaseAnswers(phase) })
      }
      clearInterval(iv)

      if (resp.session_complete) {
        finishInterview()
        return
      }

      const np = resp.next_phase
      if (np === 'adaptive') {
        setSessionPhase('adaptive')
        setPaletteOpen(false)
        if (resp.first_adaptive_question) {
          setAdaptiveQ(resp.first_adaptive_question)
          setAdaptiveIdx(0)
          setCurrentQ(resp.first_adaptive_question)
          setAnswer('')
          setSelectedOption('')
        }
        toast.success('MCQs submitted! Now: Technical Deep-Dive')
      } else if (np === 'coding' && ENABLE_CODING_PHASE) {
        enterCodingSection('Now: Coding Challenge')
      } else {
        toast.success(resp.message || 'Phase submitted!')
      }
    } catch (err) {
      clearInterval(iv)
      if (err.message && err.message.toLowerCase().includes('already completed')) {
        toast.success('Interview completed! Loading results...')
        navigate(`/results/${sessionId}`)
        return
      }
      toast.error(err.message || 'Failed to submit')
    } finally {
      setThinkingMsg('')
      setSubmitting(false)
    }
  }

  // ── Adaptive single submit ────────────────────────────────────────────────────

  const handleAdaptiveSubmit = async () => {
    if (!answer.trim()) return toast.error('Please provide an answer')
    setSubmitting(true)

    const msgs = ['Submitting...', 'Evaluating...', 'Writing your next question...']
    let mi = 0
    setThinkingMsg(msgs[0])
    const iv = setInterval(() => { mi = (mi + 1) % msgs.length; setThinkingMsg(msgs[mi]) }, 2000)

    try {
      await waitForVoice()
      const resp = await interviewAPI.submitAnswer({
        session_id: sessionId, question_id: adaptiveQ.id,
        answer_text: answer, selected_option: null, language: 'python',
      })
      clearInterval(iv)

      if (resp.session_complete) {
        finishInterview()
        return
      }

      if (resp.next_question) {
        const nq = resp.next_question
        if (nq.phase === 'coding' && ENABLE_CODING_PHASE) {
          enterCodingSection('Deep-Dive done! Now: Coding Challenge')
        } else if (nq.phase !== 'coding') {
          setAdaptiveQ(nq)
          setAdaptiveIdx(p => p + 1)
          setCurrentQ(nq)
          setAnswer('')
          if (resp.message) toast.success(resp.message)
        } else {
          // Coding paused: complete interview session
          finishInterview()
          return
        }
      }
    } catch (err) {
      clearInterval(iv)
      if (err.message && err.message.toLowerCase().includes('already completed')) {
        toast.success('Interview completed! Loading results...')
        navigate(`/results/${sessionId}`)
        return
      }
      toast.error(err.message || 'Failed to submit')
    } finally {
      setThinkingMsg('')
      setSubmitting(false)
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  if (!currentQ || !restored) return (
    <div className="page-wrapper-md" aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 80 }}>
      <div className="skeleton" style={{ width: '40%', height: 22 }} />
      <div className="skeleton" style={{ width: '90%', height: 30 }} />
      {[0, 1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 52 }} />)}
    </div>
  )

  const isAdaptive = sessionPhase === 'adaptive'
  const isCoding   = currentQ?.type === 'coding'
  const isMcq      = currentQ?.type === 'aptitude_mcq' || currentQ?.type === 'role_mcq'
  const tb         = TYPE_BADGE[currentQ.type] || TYPE_BADGE.technical
  const TbIcon     = tb.icon

  // Compute answered set
  const answeredIds = new Set(Object.entries(localAnswers)
    .filter(([, a]) => a?.selectedOption || a?.answer || (a?.code && a.code !== '# Write your solution here\n'))
    .map(([id]) => id)
  )
  if (currentQ && (selectedOption || answer || (code && code !== '# Write your solution here\n'))) {
    answeredIds.add(currentQ.id)
  }

  const totalNavigable   = navigableQuestions.length
  const adaptiveAnswered = Math.min(adaptiveIdx, 5)
  const overallAnswered  = answeredIds.size + adaptiveAnswered
  const progressPercent  = Math.round((overallAnswered / (totalNavigable + 5)) * 100)

  const paletteGroups = [
    { phase: 'aptitude_mcq', questions: navigableQuestions.filter(q => q.phase === 'aptitude_mcq') },
    { phase: 'role_mcq',     questions: navigableQuestions.filter(q => q.phase === 'role_mcq') },
    ...(ENABLE_CODING_PHASE ? [{ phase: 'coding', questions: navigableQuestions.filter(q => q.phase === 'coding') }] : []),
  ].filter(g => g.questions.length > 0 && g.phase === sessionPhase)

  const unansweredMcqs = navigableQuestions.filter(
    q => q.phase === sessionPhase && !answeredIds.has(q.id)
  ).length
  const sectionQuestions = navigableQuestions.filter(q => q.phase === sessionPhase)
  const sectionAnswered  = sectionQuestions.filter(q => answeredIds.has(q.id)).length

  const difficultyBadge = (d) =>
    d === 'easy' ? 'badge-success' : d === 'hard' ? 'badge-error' : 'badge-warning'
  const difficultyLabel = (d) => (d ? d.charAt(0).toUpperCase() + d.slice(1) : '')

  const confirmExit = () => {
    if (window.confirm('Leave the interview? Your answers so far are saved and you can come back to it.')) {
      navigate('/dashboard')
    }
  }

  return (
    <div className="session">

      {/* ── Question navigator ─────────────────────────────── */}
      {!isAdaptive && (
        <aside
          className="session-aside"
          style={{ width: paletteOpen ? 280 : 0, minWidth: paletteOpen ? 280 : 0 }}
          aria-label="Question navigator"
          aria-hidden={!paletteOpen}
        >
          {paletteOpen && (
            <>
              <div style={{ padding: '18px 20px 16px', borderBottom: '1px solid var(--rule)' }}>
                <div className="flex-between" style={{ marginBottom: 10 }}>
                  <span style={{ fontWeight: 650 }}>Questions</span>
                  <button
                    onClick={() => setPaletteOpen(false)}
                    className="navbar-logout"
                    aria-label="Hide question list"
                    title="Hide question list"
                  >
                    <ChevronLeft size={18} />
                  </button>
                </div>
                <div className="text-secondary tabular" style={{ fontSize: '0.92rem', marginBottom: 8 }}>
                  {sectionAnswered} of {sectionQuestions.length} answered
                </div>
                <div className="progress-bar">
                  <div className="progress-fill" style={{
                    width: `${sectionQuestions.length ? Math.round((sectionAnswered / sectionQuestions.length) * 100) : 0}%`,
                    transition: 'width 0.3s ease',
                  }} />
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px' }}>
                {paletteGroups.map(({ phase, questions }) => {
                  const pm = PHASE_META[phase]
                  const phaseAnswered = questions.filter(q => answeredIds.has(q.id)).length
                  return (
                    <div key={phase} style={{ marginBottom: 24 }}>
                      <div className="flex-between" style={{ marginBottom: 10, fontSize: '0.9rem' }}>
                        <span style={{ fontWeight: 600 }}>{pm.label}</span>
                        <span className="text-muted tabular">{phaseAnswered}/{questions.length}</span>
                      </div>
                      <div className="qgrid">
                        {questions.map((q, idx) => {
                          const isAnswered = answeredIds.has(q.id)
                          const isCurrent  = currentQ?.id === q.id
                          return (
                            <button
                              key={q.id}
                              onClick={() => navigateToQuestion(q)}
                              title={`Question ${idx + 1}: ${q.topic} (${q.difficulty})${isAnswered ? ', answered' : ''}`}
                              aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ''}`}
                              aria-current={isCurrent ? 'true' : undefined}
                              className={'qcell' + (isAnswered ? ' is-answered' : '') + (isCurrent ? ' is-current' : '')}
                            >
                              {idx + 1}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div style={{ borderTop: '1px solid var(--rule)', padding: 16 }}>
                {sessionPhase === 'aptitude_mcq' ? (
                  <button onClick={() => goToRoleSection()} disabled={submitting} className="btn btn-primary btn-full">
                    Continue to role questions
                  </button>
                ) : sessionPhase !== 'coding' ? (
                  <button onClick={() => handleBatchSubmit('all_mcqs')} disabled={submitting} className="btn btn-primary btn-full">
                    {submitting ? <><span className="spinner" /> {thinkingMsg || 'Submitting…'}</> : 'Submit answers'}
                  </button>
                ) : (
                  <button onClick={() => handleBatchSubmit('coding')} disabled={submitting} className="btn btn-primary btn-full">
                    {submitting ? <><span className="spinner" /> {thinkingMsg || 'Submitting…'}</> : 'Submit code and finish'}
                  </button>
                )}
              </div>
            </>
          )}
        </aside>
      )}

      {/* ── Main column ────────────────────────────────────── */}
      <div style={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto' }}>
        <header className="session-bar">
          {!isAdaptive && !paletteOpen && (
            <button onClick={() => setPaletteOpen(true)} className="btn btn-secondary btn-sm">
              <LayoutGrid size={15} /> Questions
            </button>
          )}
          <span style={{ fontWeight: 650 }}>
            {isAdaptive ? `Follow-up ${adaptiveIdx + 1} of 5` : PHASE_META[currentQ.type]?.label || 'Interview'}
          </span>

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 14 }}>
            <SectionTimer remaining={timeRemaining} limitSeconds={sectionLimit} label={SECTION_LABEL[sessionPhase] || 'Section'} />
            <span className="text-secondary tabular" style={{ fontSize: '0.9rem', whiteSpace: 'nowrap' }}>
              {progressPercent}% done
            </span>
            <div className="progress-bar session-progress" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${progressPercent}%`, transition: 'width 0.3s ease' }} />
            </div>
            <button onClick={confirmExit} className="btn btn-ghost btn-sm" title="Save and leave">
              Save and leave
            </button>
          </div>
        </header>

        <div style={{ maxWidth: isCoding ? 1280 : 860, margin: '0 auto', padding: '32px 32px 64px' }}>
          <div style={isCoding ? { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 20, alignItems: 'start' } : undefined}>

            {isCoding ? (
              <>
                <div className="sheet">
                  <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
                    <span className="badge badge-neutral"><TbIcon size={12} /> {tb.label}</span>
                    <span className={`badge ${difficultyBadge(currentQ.difficulty)}`}>{difficultyLabel(currentQ.difficulty)}</span>
                    {currentQ.topic && <span className="badge badge-neutral">{currentQ.topic}</span>}
                  </div>

                  <div className="speaker"><span className="speaker-dot" aria-hidden="true" />Interviewer</div>
                    <h2 key={`q-${currentQ.id}`} className="question-text q-enter">{currentQ.question}</h2>

                  {currentQ.test_cases && currentQ.test_cases.length > 0 && (
                    <div>
                      <h3 style={{ fontSize: '0.95rem', marginBottom: 4 }}>Sample test cases</h3>
                      <p className="text-muted" style={{ fontSize: '0.85rem', marginBottom: 10 }}>
                        Your final score also uses hidden test cases that check edge cases.
                      </p>
                      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                        {currentQ.test_cases.map((_, idx) => (
                          <button key={idx} onClick={() => setActiveTestCase(idx)}
                            className={`btn btn-sm ${activeTestCase === idx ? 'btn-primary' : 'btn-secondary'}`}>
                            Case {idx + 1}
                          </button>
                        ))}
                      </div>
                      {currentQ.test_cases[activeTestCase] && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                          <div>
                            <div className="label" style={{ marginBottom: 4 }}>Input</div>
                            <pre className="code-block">
                              {currentQ.test_cases[activeTestCase].input_args ? JSON.stringify(currentQ.test_cases[activeTestCase].input_args) : currentQ.test_cases[activeTestCase].input}
                            </pre>
                          </div>
                          <div>
                            <div className="label" style={{ marginBottom: 4 }}>Expected output</div>
                            <pre className="code-block">
                              {typeof currentQ.test_cases[activeTestCase].expected_output === 'object' ? JSON.stringify(currentQ.test_cases[activeTestCase].expected_output) : currentQ.test_cases[activeTestCase].expected_output}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="sheet">
                  <div className="flex-between" style={{ marginBottom: 14 }}>
                    <h3 style={{ fontSize: '1rem' }}>Your solution</h3>
                    <label className="visually-hidden" htmlFor="lang-select">Language</label>
                    <select id="lang-select" value={langId} onChange={e => setLangId(Number(e.target.value))}
                      className="form-select" style={{ width: 'auto', minWidth: 130, padding: '6px 10px', fontSize: 14 }}>
                      {LANGUAGE_IDS.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>

                  <MemoizedEditor code={code} langId={langId} onChange={handleCodeChange} />

                  {codeResult && (
                    <div className={`callout ${codeResult.status?.includes('Accepted') ? 'callout-success' : 'callout-error'}`}
                      style={{ marginBottom: 14, fontFamily: 'var(--font-mono)', fontSize: 13, flexDirection: 'column' }}>
                      <strong style={{ color: 'inherit' }}>{codeResult.status}</strong>
                      {codeResult.message && <div style={{ color: 'var(--ink)' }}>{codeResult.message}</div>}
                      {codeResult.test_results?.length > 0 ? (
                        <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--ink)' }}>
                          {codeResult.test_results.map(t => (
                            <li key={t.label}>
                              <span style={{ color: t.passed ? 'var(--success)' : 'var(--danger)' }}>{t.passed ? '✓' : '✗'}</span> {t.label}
                              {!t.passed && t.error && <div style={{ whiteSpace: 'pre-wrap', opacity: 0.85 }}>{t.error}</div>}
                              {!t.passed && !t.error && !t.hidden && (
                                <div style={{ whiteSpace: 'pre-wrap', opacity: 0.85 }}>Expected {JSON.stringify(t.expected)}, got {JSON.stringify(t.got)}</div>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : codeResult.stdout && <div style={{ color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>{codeResult.stdout}</div>}
                      {codeResult.stderr && <div style={{ whiteSpace: 'pre-wrap' }}>{codeResult.stderr}</div>}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 10 }}>
                    <button onClick={handleRunCode} disabled={runningCode} className="btn btn-secondary" style={{ flex: 1 }} title="Runs the sample test cases shown on the left">
                      {runningCode ? <><span className="spinner" /> Running…</> : <><Code size={15} /> Run sample tests</>}
                    </button>
                    <button onClick={() => handleBatchSubmit('coding')} disabled={submitting} className="btn btn-primary" style={{ flex: 1 }}>
                      {submitting ? <><span className="spinner" /> {thinkingMsg || 'Submitting…'}</> : 'Submit code and finish'}
                    </button>
                  </div>
                </div>
              </>

            ) : isMcq ? (
              (() => {
                const allNavMcqs = navigableQuestions.filter(q => q.phase === sessionPhase)
                const ci = allNavMcqs.findIndex(q => q.id === currentQ.id)
                const prevQ = ci > 0 ? allNavMcqs[ci - 1] : null
                const nextQ = ci < allNavMcqs.length - 1 ? allNavMcqs[ci + 1] : null

                return (
                  <div className="sheet" style={{ padding: '32px 36px' }}>
                    <div className="flex-between" style={{ marginBottom: 18, flexWrap: 'wrap', gap: 10 }}>
                      <span className="text-secondary tabular">
                        Question <strong>{ci + 1}</strong> of {allNavMcqs.length}
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {currentQ.topic && <span className="badge badge-neutral">{currentQ.topic}</span>}
                        <span className={`badge ${difficultyBadge(currentQ.difficulty)}`}>{difficultyLabel(currentQ.difficulty)}</span>
                      </div>
                    </div>

                    <div className="speaker"><span className="speaker-dot" aria-hidden="true" />Interviewer</div>
                    <h2 key={`q-${currentQ.id}`} className="question-text q-enter">{currentQ.question}</h2>

                    <div key={`opts-${currentQ.id}`} className="q-options" role="group" aria-label="Answer options" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 28 }}>
                      {currentQ.options?.map((opt, oi) => (
                        <button
                          key={opt}
                          type="button"
                          className="choice"
                          aria-pressed={selectedOption === opt}
                          onClick={() => setSelectedOption(opt)}
                          
                        >
                          <span className="option-key" aria-hidden="true">{String.fromCharCode(65 + oi)}</span>
                          {/* options are stored as "A) text"; the letter is already shown in the key */}
                          <span style={{ lineHeight: 1.45, flex: 1 }}>{String(opt).replace(/^\s*[A-D][).:]\s*/, '')}</span>
                        </button>
                      ))}
                    </div>

                    <div className="flex-between" style={{ paddingTop: 20, borderTop: '1px solid var(--rule)', flexWrap: 'wrap', gap: 12 }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button onClick={() => prevQ && navigateToQuestion(prevQ)} disabled={!prevQ} className="btn btn-secondary">
                          <ChevronLeft size={16} /> Previous
                        </button>
                        <button onClick={() => nextQ && navigateToQuestion(nextQ)} disabled={!nextQ} className="btn btn-secondary">
                          Next <ChevronRight size={16} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                        {unansweredMcqs > 0 && (
                          <span className="text-secondary" style={{ fontSize: '0.9rem' }}>{unansweredMcqs} left unanswered</span>
                        )}
                        {sessionPhase === 'aptitude_mcq' ? (
                          <button onClick={() => goToRoleSection()} disabled={submitting} className="btn btn-primary">
                            Continue to role questions <ChevronRight size={16} />
                          </button>
                        ) : (
                          <button onClick={() => handleBatchSubmit('all_mcqs')} disabled={submitting} className="btn btn-primary">
                            {submitting ? <><span className="spinner" /> {thinkingMsg || 'Submitting…'}</> : 'Submit answers'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })()

            ) : (
              <div className="sheet" style={{ padding: '32px 36px' }}>
                <div className="flex-between" style={{ marginBottom: 18, flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {currentQ.topic && <span className="badge badge-neutral">{currentQ.topic}</span>}
                    <span className={`badge ${difficultyBadge(currentQ.difficulty)}`}>{difficultyLabel(currentQ.difficulty)}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => speakQuestion(currentQ.question)} className="btn btn-secondary btn-sm" title="Read the question aloud">
                      <Volume2 size={15} /> Read aloud
                    </button>
                    <button onClick={toggleListening} className={`btn btn-sm ${isListening ? 'btn-danger' : 'btn-secondary'}`}>
                      {isListening ? <><MicOff size={15} /> Stop dictation</> : <><Mic size={15} /> Dictate answer</>}
                    </button>
                  </div>
                </div>

                <div className="speaker"><span className="speaker-dot" aria-hidden="true" />Interviewer</div>
                    <h2 key={`q-${currentQ.id}`} className="question-text q-enter">{currentQ.question}</h2>

                {isListening && (
                  <div className="callout callout-error" style={{ marginBottom: 14, alignItems: 'center', borderLeftWidth: 3 }}>
                    <span className="rec-dot" aria-hidden="true" />
                    <span style={{ color: 'var(--ink)', whiteSpace: 'nowrap' }}>Listening</span>
                    <div style={{ flex: 1, maxWidth: 320 }}>
                      <AudioWaveform isActive={isListening} height={26} barCount={28} />
                    </div>
                  </div>
                )}

                <label htmlFor="adaptive-answer" className="speaker" style={{ marginTop: 8 }}><span className="speaker-dot" aria-hidden="true" style={{ background: 'var(--orange)' }} />Your answer</label>
                <textarea
                  id="adaptive-answer"
                  value={answer}
                  onChange={e => setAnswer(e.target.value)}
                  className="form-input answer-box"
                  placeholder="Type here, or use Dictate answer to speak."
                />

                <div className="flex-between" style={{ marginTop: 18, flexWrap: 'wrap', gap: 12 }}>
                  <span className="text-muted tabular" style={{ fontSize: '0.9rem' }}>
                    {answer.split(/\s+/).filter(Boolean).length} words
                    {voiceStatus === 'analyzing' && ' · Analyzing your voice…'}
                    {voiceStatus === 'done' && ' · Voice confidence recorded'}
                  </span>
                  <button onClick={handleAdaptiveSubmit} disabled={submitting || !answer.trim()} className="btn btn-primary">
                    {submitting
                      ? <><span className="spinner" /> {thinkingMsg || 'Marking…'}</>
                      : <><Send size={15} /> Submit answer</>}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
