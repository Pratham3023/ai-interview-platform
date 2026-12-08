/**
 * Records microphone audio as 16 kHz mono 16-bit WAV, the format the backend's
 * Librosa voice analyzer reads without needing ffmpeg.
 *
 * Audio from several start/stop rounds on the same question is kept together
 * until reset(), so pausing dictation doesn't lose the earlier part.
 */
const TARGET_RATE = 16000

export default class WavRecorder {
  constructor() {
    this.chunks = []
    this.sourceRate = TARGET_RATE
    this.ctx = null
    this.stream = null
    this.node = null
    this.source = null
  }

  get supported() {
    return !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext))
  }

  async start() {
    if (!this.supported || this.node) return false
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    const Ctx = window.AudioContext || window.webkitAudioContext
    this.ctx = new Ctx()
    this.sourceRate = this.ctx.sampleRate
    this.source = this.ctx.createMediaStreamSource(this.stream)
    // ScriptProcessor is deprecated but works everywhere without a separate worklet file
    this.node = this.ctx.createScriptProcessor(4096, 1, 1)
    this.node.onaudioprocess = (e) => {
      this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
    }
    this.source.connect(this.node)
    this.node.connect(this.ctx.destination)
    return true
  }

  stop() {
    try { this.source?.disconnect() } catch { /* already disconnected */ }
    try { this.node?.disconnect() } catch { /* already disconnected */ }
    this.stream?.getTracks().forEach(t => t.stop())
    this.ctx?.close().catch(() => {})
    this.node = null
    this.source = null
    this.stream = null
    this.ctx = null
  }

  reset() {
    this.stop()
    this.chunks = []
  }

  /** Seconds of audio recorded so far. */
  get duration() {
    const n = this.chunks.reduce((s, c) => s + c.length, 0)
    return n / this.sourceRate
  }

  /** The recording as a WAV Blob, or null when nothing was recorded. */
  toWav() {
    const total = this.chunks.reduce((s, c) => s + c.length, 0)
    if (!total) return null
    const input = new Float32Array(total)
    let off = 0
    for (const c of this.chunks) { input.set(c, off); off += c.length }

    // Downsample by averaging to 16 kHz
    const ratio = this.sourceRate / TARGET_RATE
    const outLen = Math.floor(input.length / ratio)
    const pcm = new Int16Array(outLen)
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio)
      const end = Math.min(Math.floor((i + 1) * ratio), input.length)
      let sum = 0
      for (let j = start; j < end; j++) sum += input[j]
      const v = Math.max(-1, Math.min(1, sum / Math.max(end - start, 1)))
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
    }

    const buf = new ArrayBuffer(44 + pcm.length * 2)
    const dv = new DataView(buf)
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)) }
    str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE')
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true)
    dv.setUint32(24, TARGET_RATE, true); dv.setUint32(28, TARGET_RATE * 2, true)
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true)
    str(36, 'data'); dv.setUint32(40, pcm.length * 2, true)
    new Int16Array(buf, 44).set(pcm)
    return new Blob([buf], { type: 'audio/wav' })
  }
}
