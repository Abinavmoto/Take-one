import {packetCapture,prepareCapture} from './sync.js'
// Prepare the local module before Record is enabled. Never await a fetch
// between a click and the browser's device or screen permission prompt.
// Failure disables timestamped recording, leaving the rest of Studio usable.
const unavailable=await prepareCapture().then(()=>false,()=>true)
// Invoke in the button's click handler. Never open a device before user consent.
// Keep one stream per source so a voice-over can be replaced without
// discarding camera footage or hearing the microphone twice.
const VIDEO = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/mp4;codecs=avc1.420028', 'video/mp4', 'video/webm']
const AUDIO = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm']
const MAX_BYTES = 512 * 1024 * 1024
const cancelled = () => new DOMException('Capture cancelled.', 'AbortError')

function explain(error, device) {
  const details = {
    NotAllowedError: 'Permission was denied or the picker was cancelled. Review site permissions and try again.',
    NotFoundError: 'No matching device is available. Connect it or deselect this input.',
    NotReadableError: 'The device is busy or blocked by system privacy settings.',
    InvalidStateError: 'Start capture from a button in the active browser tab.',
    OverconstrainedError: 'This device cannot capture at the requested settings.',
    SecurityError: 'Browser security settings prevented capture.'
  }
  if (error?.name === 'AbortError') return error
  return new DOMException(device + ' — ' + (details[error?.name] || error?.message || 'Capture failed.'), error?.name || 'OperationError')
}

function recorderFor(stream, isVideo) {
  const enc = isVideo ? { videoBitsPerSecond: 12_000_000 } : { audioBitsPerSecond: 160_000 }
  for (const mimeType of [...(isVideo ? VIDEO : AUDIO), null]) {
    if (mimeType && !MediaRecorder.isTypeSupported?.(mimeType)) continue
    try {
      return new MediaRecorder(stream, mimeType ? { ...enc, mimeType } : enc)
    } catch (error) {
      if (error.name !== 'NotSupportedError' || !mimeType) throw error
    }
  }
}

export async function startCapture({
  screen = false, camera = false, mic = false, systemAudio = false, lowLoad = false,
  signal, onended = () => {}
} = {}) {
  if (signal?.aborted) throw cancelled()
  if (!screen && !camera && !mic) throw new Error('Select a screen, camera or microphone.')
  if (!globalThis.isSecureContext) throw new Error('Use HTTPS or localhost to record.')
  if (!globalThis.MediaRecorder) throw new Error('This browser does not support media recording.')
  if ((mic || screen && systemAudio) && unavailable && globalThis.MediaStreamTrackProcessor && globalThis.AudioData?.prototype.copyTo)
    throw new Error('Blood capture unavailable. Reload the editor to record audio.')
  const media = navigator.mediaDevices
  if (screen && !media?.getDisplayMedia) throw new Error('Screen recording is unavailable here. Try a desktop browser.')
  if ((camera || mic) && !media?.getUserMedia) throw new Error('Camera and microphone capture are unavailable here.')

  const streams = {}, warnings = [], inputs = [], parts = []
  let ending, startedAt, total = 0, active = false, aborted = false, wake
  const interrupted = new Promise(resolve => { wake = resolve })
  const closeTracks = stream => stream.getTracks().forEach(track => track.stop())
  function release() {
    for (const input of inputs) closeTracks(input)
    signal?.removeEventListener('abort', abort)
  }
  // Abort can't dismiss a browser-owned permission dialog. If consent arrives
  // after cancellation, stop the newly obtained hardware before returning.
  async function acquire(label, request) {
    const result = request.then(stream => {
      if (aborted) { closeTracks(stream); return null }
      inputs.push(stream)
      return stream
    }).catch(error => { throw explain(error, label) })
    const stream = await Promise.race([result, interrupted])
    if (!stream || aborted) throw cancelled()
    return stream
  }
  // WebRTC video metadata may report a hardware capture timestamp on the
  // same performance timeline. Correct initial camera latency only when
  // the browser supplies both clocks. Never infer delay from UI callbacks.
  function observeVideo(kind,meta) {
    const item=parts.find(p=>p.kind===kind)
    if(!item||item.observed||!active)return
    const {captureTime,mediaTime}=meta
    if(!Number.isFinite(captureTime)||!Number.isFinite(mediaTime))return
    const first=captureTime-mediaTime*1000
    if(first>=item.start-10&&first<=performance.now()+5){
      item.observed=true
      item.start=Math.max(first,item.start)
    }
  }
  function account(bytes){
    total+=bytes
    if(total>=MAX_BYTES)finish(new Error('512 MiB take limit reached. Start a new take to continue.'))
  }
  function stop() {
    if (ending) return ending
    active = false
    const end = performance.now()
    for (const item of parts) {
      const rec = item.rec
      if (item.pcm) {
        item.complete=item.pcm.stop(end,aborted).then(output=>{item.output=output},error=>{item.error=error})
      } else if (rec.state !== 'inactive') rec.stop()
    }
    release()
    ending = Promise.all(parts.map(p => p.complete)).then(() => {
      if (aborted) return []
      const clips = []
      for (const { kind, rec, data, start, error, pcm, output } of parts) {
        if(pcm){
          if(output){
            clips.push({kind,...output,offset:0,duration:(end-startedAt)/1000})
            const s=output.sync
            if(s.issue===1)warnings.push(kind+' had '+s.missingSeconds.toFixed(2)+' s of missing audio. Silence preserves timing. Review the take.')
            if(s.issue===2)warnings.push(kind+' had overlapping audio packets. Review the take.')
            if(s.issue===3)warnings.push(kind+' reached the audio size limit. Review the end of the take.')
            if(s.issue===4)warnings.push(kind+' started '+s.offset.toFixed(2)+' s late. Review the start of the take.')
          }else warnings.push(error?.message||'No audio packets recorded for '+kind+'.')
          continue
        }
        if (error || !data.length) {
          warnings.push(error?.message || 'No data recorded for ' + kind + '.')
          continue
        }
        const type = data[0].type || rec.mimeType
        const blob = new Blob(data, { type })
        data.length = 0
        clips.push({ kind, blob, offset: (start - startedAt) / 1000, duration: (end - start) / 1000 })
      }
      if (!clips.length) throw new Error(warnings.join(' ') || 'Recording was empty. Try a longer take.')
      return clips
    })
    // The UI may call stop() after the system Stop Sharing control. Do not
    // surface a rejection before the caller has retrieved the same promise.
    ending.catch(() => {})
    return ending
  }
  function abort() {
    aborted = true
    wake(null)
    for (const p of parts) p.data.length = 0
    return stop()
  }
  function finish(error = null) {
    if (aborted || ending) return
    if (!active) { abort(); return }
    stop()
    queueMicrotask(() => onended(error))
  }
  function source(kind, track) {
    if (!track || track.readyState !== 'live') throw new Error('No active ' + kind + ' source.')
    const stream = new MediaStream([track])
    streams[kind] = stream
    track.addEventListener('ended', () => finish(), { once: true })
  }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    if (screen) {
      const display = await acquire('Screen', media.getDisplayMedia({
        video: lowLoad ? { frameRate:{max:15},width:{max:1280},height:{max:720} } :
          { frameRate: { ideal: 30 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: Boolean(systemAudio)
      }))
      source('screen', display.getVideoTracks()[0])
      if (systemAudio) {
        if (display.getAudioTracks().length) source('system', display.getAudioTracks()[0])
        else warnings.push('Screen audio is unavailable for this selection. Only selected devices will be recorded.')
      }
    }
    if (camera || mic) {
      const device = await acquire([camera && 'Camera', mic && 'Microphone'].filter(Boolean).join(' and '),
        media.getUserMedia({
          video: !camera ? false : lowLoad ?
            {width:{ideal:640},height:{ideal:360},frameRate:{ideal:15}} :
            {width:{ideal:screen?960:1920},height:{ideal:screen?540:1080},frameRate:{ideal:30}},
          audio: mic ? { echoCancellation: true, noiseSuppression: true, sampleRate: { ideal: 48000 } } : false
        }))
      if (camera) source('camera', device.getVideoTracks()[0])
      if (mic) source('voice', device.getAudioTracks()[0])
    }
    if (aborted) throw cancelled()
    for (const [kind, stream] of Object.entries(streams)) {
      const audio=stream.getAudioTracks()[0]
      const pcm=audio&&packetCapture(audio,account,error=>finish(explain(error,kind)))
      if(pcm){
        parts.push({kind,pcm,data:[],complete:Promise.resolve()})
        continue
      }
      if(audio)warnings.push(kind+' uses the browser recorder. Packet timing and gap detection are unavailable.')
      const rec = recorderFor(stream, stream.getVideoTracks().length > 0)
      const part = { kind, rec, data: [] }
      part.complete = new Promise(resolve => {
        rec.onstop = () => { resolve(); if (active) finish() }
        part.cancelStart = resolve
      })
      rec.ondataavailable = ({ data }) => {
        if (aborted || !data?.size) return
        part.data.push(data)
        account(data.size)
      }
      rec.onerror = event => {
        part.error = explain(event.error, kind)
        finish(part.error)
      }
      parts.push(part)
    }
    startedAt = performance.now()
    for (const p of parts) {
      p.start = performance.now()
      if(p.pcm)p.pcm.start(startedAt)
      else p.rec.start(1000)
    }
    active = true
    const interruptedInputs=()=>parts.filter(p=>p.pcm?.issue).map(p=>p.kind)
    const confirmedIssue=()=>parts.some(p=>p.pcm?.issue&&p.pcm.issue!==5)
    const voice=parts.find(p=>p.kind==='voice')?.pcm
    const voiceLevel=voice?()=>voice.level:null
    return { stop, abort, streams, warnings, startedAt, observeVideo, interruptedInputs, confirmedIssue, voiceLevel }
  } catch (error) {
    for (const p of parts) if (p.rec?.state === 'inactive') p.cancelStart()
    abort()
    throw error
  }
}
