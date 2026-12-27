// Frame classifier trained on Free Spoken Digit Dataset v1.0.10 and synthetic
// non-speech. Weights licensed CC BY-SA 4.0. See speech.json and web/audio.
// No audio leaves this browser. Only static files from this module's directory
// are requested. The module has no imports and no network or file capability.
let ready
const samples = 256, rate = 8000, seconds = samples / rate
const model = 'Take One Speech 1'
async function loadVoice() {
  const [wasm, json] = await Promise.all(['blood-speech.wasm','speech.json'].map(name =>
    fetch(new URL(name, import.meta.url), { mode:'same-origin', credentials:'omit' })))
  if (!wasm.ok || !json.ok) throw new Error('Speech model unavailable. Reload and try again.')
  const [code, weights] = await Promise.all([WebAssembly.compile(await wasm.arrayBuffer()), json.json()])
  if (weights.version !== 1 || !Array.isArray(weights.weights) || weights.weights.length !== 521 ||
      !weights.weights.every(Number.isFinite)) throw new Error('Speech model is out of date. Reload and try again.')
  return { code, weights: new Float32Array(weights.weights) }
}

async function detector() {
  ready ||= loadVoice().catch(error => { ready = null; throw error })
  const network = await ready
  // Each analysis owns one small instance. Concurrent analyses never alias.
  const e = new WebAssembly.Instance(network.code, {}).exports
  e.__wasm_call_ctors?.()
  const weights = e.blood_alloc(network.weights.byteLength, 16)
  const pcm = e.blood_alloc(samples * 4, 16)
  if (!weights || !pcm) throw new Error('Cannot allocate speech detector buffers.')
  new Float32Array(e.memory.buffer, weights, network.weights.length).set(network.weights)
  return {
    frame: new Float32Array(e.memory.buffer, pcm, samples),
    score: () => e.speech_score(pcm, samples * 4, weights, network.weights.byteLength)
  }
}

function abortIfNeeded(signal) {
  if (signal?.aborted) throw new DOMException('Analysis cancelled.', 'AbortError')
}

// Keep the more energetic stereo channel per frame rather than cancelling
// opposite-phase mic samples or halving the energy on single-channel takes.
function resample(frame, channels, at, ratio) {
  let level = -1
  for (const channel of channels) {
    const n = Math.min(channel.length, Math.round((at + samples) * ratio))
    let sum = 0
    for (let i = Math.round(at * ratio); i < n; i++) sum += channel[i] * channel[i]
    if (sum <= level) continue
    level = sum
    let src = Math.round(at * ratio)
    for (let i = 0; i < samples; i++) {
      const end = Math.min(n, Math.round((at + i + 1) * ratio))
      let v = 0
      const count = end - src
      while (src < end) v += channel[src++]
      frame[i] = count > 0 ? v / count : 0
    }
  }
  return level / (samples * ratio)
}

// Return suggestions in source time. No detected speech => no destructive edit.
// Padding protects consonants near voiced frames. A long pause alone does not
// qualify as silence unless the model also rejects the audio between words.
export async function detectSpeech(audioBuffer, {
  padding = .18, minGap = .35, signal, onProgress
} = {}) {
  const { numberOfChannels, sampleRate, length } = audioBuffer
  if (!numberOfChannels || !(sampleRate >= rate) || !Number.isFinite(sampleRate) || !(length >= 0))
    throw new Error('Select an audio track sampled at 8 kHz or higher.')
  if (!Number.isFinite(padding) || padding < 0 || !Number.isFinite(minGap) || minGap < 0)
    throw new Error('Please use a valid speech edit range.')
  abortIfNeeded(signal)
  const duration = length / sampleRate
  const unchanged = { duration, removed: 0, segments: [], model }
  if (duration < .15) return unchanged
  const channels = Array.from({ length: Math.min(2, numberOfChannels) }, (_, i) => audioBuffer.getChannelData(i))
  const { frame, score } = await detector()
  const n = Math.ceil(duration / seconds)
  const levels = new Float32Array(n), voice = new Float32Array(n)
  let maximum = 0
  let yieldAfter = performance.now() + 14
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0 && performance.now() >= yieldAfter) {
      onProgress?.(i/n)
      await new Promise(resolve => setTimeout(resolve, 0))
      yieldAfter = performance.now() + 14
    }
    abortIfNeeded(signal)
    const energy = resample(frame, channels, i * samples, sampleRate / rate)
    maximum = Math.max(maximum, energy)
    levels[i] = energy
    voice[i] = energy > 1e-7 ? score() : -100
  }
  onProgress?.(1)
  // Require local agreement before retaining a syllable. A solitary click or
  // drop-out cannot create an edit by itself.
  const threshold = Math.max(1e-7, maximum * .00001)
  const positive = i => i >= 0 && i < n && voice[i] >= 0 && levels[i] >= threshold
  const segments = []
  for (let i = 0; i < n; i++) {
    if (!positive(i) || !(positive(i-1) || positive(i+1) || positive(i-2) || positive(i+2))) continue
    const start = Math.max(0, i * seconds - padding)
    const end = Math.min(duration, (i+1) * seconds + padding)
    const last = segments.at(-1)
    if (last && start - last.end <= minGap) last.end = end
    else segments.push({ start, end })
  }
  if (!segments.length) return unchanged
  if (segments[0].start < minGap) segments[0].start = 0
  if (duration - segments.at(-1).end < minGap) segments.at(-1).end = duration
  const removed = Math.max(0, duration - segments.reduce((s, clip) => s + clip.end - clip.start, 0))
  return { duration, removed, segments, model }
}
