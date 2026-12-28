import {startCapture} from './capture.js'
import {detectSpeech} from './autoedit.js'
import {FPS,all,cutRanges,duration,end,frameText,make,speechPlan,track} from './edit.js'
import {audioContext,ingest,trackLevels} from './media.js'
import {canUseAudio,clipAudio} from './clip-audio.js'

const names = {screen:'Screen', camera:'Camera', voice:'Voice', system:'System audio'}
const seconds = frames => (frames/FPS).toFixed(2) + ' s'

// Native dialog close events can arrive after a new dialog has opened. Detach
// handlers before programmatically leaving the panel or opening a different one.
function lifecycle(api, cleanup, cancel) {
  const {modal} = api
  let done = false
  function detach() {
    if (done) return
    done = true
    modal.onclose = modal.oncancel = null
    cleanup()
  }
  function leave() { detach(); api.close() }
  modal.onclose = () => { if (!modal.open) detach() }
  modal.oncancel = event => { event.preventDefault(); (cancel || leave)() }
  return {leave, detach}
}

export function recordPanel(api, voiceOnly = false) {
  const {p,f,modal,title,notify,commit,put} = api
  const el = id => modal.querySelector('#'+id)
  const canShare = !!navigator.mediaDevices?.getDisplayMedia
  const inputs = {screen:canShare && !voiceOnly, camera:false, mic:true, systemAudio:false, lowLoad:false}
  let request, recording, timer, meter, adding = false, discard = false
  function stopPreview() {
    clearInterval(timer)
    meter?.disconnect()
    meter = null
    for (const v of modal.querySelectorAll('video')) v.srcObject = null
  }
  const {leave} = lifecycle(api, () => {
    stopPreview()
    request?.abort()
  }, cancel)
  function cancel() {
    if (adding) return
    if (recording && !discard) {
      discard = true
      el('discard').textContent = 'Confirm discard'
      el('status').textContent = 'The take is still recording. Confirm discard to delete it.'
      return
    }
    leave()
  }
  function setup(message = '') {
    title('Record', `
      <p>Choose inputs for this take. Each source gets its own track at <code>${frameText(f)}</code>.</p>
      <label class="check"><input type="checkbox" id="recScreen">Screen or window</label>
      <label class="check" style="margin-left:26px"><input type="checkbox" id="recSystem">Include shared audio if available</label>
      <label class="check"><input type="checkbox" id="recCamera">Camera</label>
      <label class="check"><input type="checkbox" id="recMic">Microphone</label>
      <label class="check" id="loadChoice"><input type="checkbox" id="recLowLoad">Reduce video load · 15 fps, up to 720p screen</label>
      <p id="mode" class="tip"></p>
      <p role="alert" id="problem" style="color:#ff8795"></p>
      <footer><button id="cancelTake">Cancel</button><button class="primary" id="beginTake">Start recording</button></footer>`)
    const screen = el('recScreen'), system = el('recSystem')
    const camera = el('recCamera'), mic = el('recMic')
    screen.checked = inputs.screen
    screen.disabled = !canShare
    system.checked = inputs.systemAudio
    camera.checked = inputs.camera
    mic.checked = inputs.mic
    const light=el('recLowLoad')
    light.checked=inputs.lowLoad
    function update() {
      system.disabled = !screen.checked
      if (!screen.checked) system.checked = false
      el('loadChoice').hidden=!screen.checked&&!camera.checked
      Object.assign(inputs, {lowLoad:light.checked, screen:screen.checked, systemAudio:system.checked, camera:camera.checked, mic:mic.checked})
      el('beginTake').disabled = !inputs.screen && !inputs.camera && !inputs.mic
      el('mode').textContent = !canShare ? 'This browser does not support screen sharing here.' :
        inputs.screen && inputs.camera ? 'The camera starts as a movable inset over the screen.' :
        !inputs.screen && !inputs.camera ? 'For a voice-over, record with only the microphone selected.' :
        'Your take stays local. Stop recording to add it to the timeline.'
    }
    for (const input of [screen,system,camera,mic,light]) input.onchange = update
    update()
    el('problem').textContent = message
    el('cancelTake').onclick = leave
    el('beginTake').onclick = begin
  }
  async function begin() {
    request = new AbortController()
    const {signal} = request
    title('Allow recording', `
      <p>Choose the source in the browser prompt and allow the selected inputs.</p>
      <progress aria-label="Waiting for permissions"></progress>
      <footer><button id="cancelTake">Cancel</button></footer>`)
    el('cancelTake').onclick = leave
    try {
      const take = await startCapture({...inputs, signal, onended:error=>finish(error)})
      if (signal.aborted) { await take.abort(); return }
      recording = take
      title('Recording', `
        <div class="row"><i class="dot"></i><code id="elapsed">00:00:00:00</code><span id="sources" class="muted"></span></div>
        <div id="preview" style="position:relative;line-height:0"></div>
        <div class="row" id="level" hidden><span>Mic level</span><progress max="1" value="0" aria-label="Microphone level"></progress></div>
        <div id="captureGap" role="alert" style="color:#ffab80" hidden></div>
        <p role="status" id="status"></p>
        <footer><button id="discard">Discard</button><button id="finishTake" class="primary">Stop &amp; add</button></footer>`)
      el('discard').onclick = cancel
      el('finishTake').onclick = () => finish()
      el('sources').textContent = Object.keys(take.streams).map(k=>names[k]).join(' · ')
      el('status').textContent = take.warnings.join(' ')
      for (const kind of ['screen','camera']) {
        const stream = take.streams[kind]
        if (!stream) continue
        const v = document.createElement('video')
        v.muted = v.autoplay = v.playsInline = true
        v.srcObject = stream
        if (kind==='camera' && inputs.screen) v.style.cssText='position:absolute;width:28%;right:4%;bottom:6%'
        el('preview').append(v)
        v.requestVideoFrameCallback?.((_,meta)=>take.observeVideo?.(kind,meta))
        v.play().catch(()=>{})
      }
      let analyse = () => {}
      if (take.streams.voice) {
        // The meter never connects to the speakers. Meter failure must not
        // interrupt recording on platforms without a usable AudioContext.
        try {
          const context = audioContext()
          context.resume().catch(()=>{})
          meter = context.createMediaStreamSource(take.streams.voice)
          const analyser = context.createAnalyser()
          meter.connect(analyser)
          const data = new Float32Array(analyser.fftSize)
          el('level').hidden = false
          analyse = () => {
            analyser.getFloatTimeDomainData(data)
            let peak = 0
            for (const sample of data) peak = Math.max(peak, Math.abs(sample))
            el('level').querySelector('progress').value = Math.sqrt(peak)
          }
        } catch {}
      }
      let reported = ''
      timer = setInterval(() => {
        const frames = Math.floor((performance.now()-take.startedAt)*FPS/1000)
        el('elapsed').textContent = frameText(frames)
        analyse()
        const affected = take.interruptedInputs().map(k=>names[k]).join(' and ')
        if (affected && affected!==reported) {
          reported = affected
          const warning = el('captureGap')
          warning.hidden = false
          warning.textContent = 'Audio gap in '+affected+'. Stop and check this take. Try recording sound separately.'
        }
        if (frames+f>=108000) finish(new Error('Reached the one-hour timeline limit.'))
      }, 90)
    } catch (error) {
      if (signal.aborted) return
      stopPreview()
      recording = null
      request.abort()
      setup(error.message)
    }
  }
  async function finish(reason) {
    if (adding || !recording || request.signal.aborted) return
    adding = true
    stopPreview()
    const take = recording
    recording = null
    title('Adding take', '<progress aria-label="Decoding recording"></progress>')
    const errors = reason ? [reason.message] : []
    try {
      const parts = await take.stop()
      errors.push(...take.warnings)
      const clips = [],takeId=crypto.randomUUID()
      for (const {kind,blob,offset,duration:hint,sync} of parts) {
        try {
          // A few MediaRecorder implementations label an audio-only MP4
          // as video/mp4. The requested track type takes precedence.
          const type = kind==='system' || kind==='voice' ? 'audio' : 'video'
          const a = await ingest(blob,names[kind],hint,undefined,type)
          if (type==='audio' && Math.abs(a.audio.duration-hint)>.35) {
            errors.push(names[kind]+' length differs from the recording clock. Check sync or retry with fewer inputs.')
          }
          Object.assign(a,{take:takeId,takeOffset:Math.round(offset*FPS),sync})
          const start = f + Math.round(offset*FPS)
          const endpoint=Math.round((offset+hint)*FPS)
          // Round the shared stop once. Independent start/duration rounding
          // can otherwise leave a stray frame at the end of a camera track.
          const span=endpoint-Math.round(offset*FPS)
          const len = Math.min(type==='video'||sync?Math.max(1,span):a.len,108000-start)
          if (len<1) throw Error('No space at the end of the timeline.')
          const inset = kind==='camera' && clips.some(x=>x.kind==='screen')
          const props = inset ? {scale:.28,x:32,y:30} : {}
          const clip = make(a.kind,a.name,start,len,{src:a.id,max:Math.max(a.len,len),...props,...(sync?{sync}:{})})
          clips.push({kind,clip})
        } catch (error) {
          errors.push(names[kind]+' — '+error.message)
        }
      }
      if (!clips.length) throw Error(errors.join(' ') || 'No input was recorded.')
      commit(()=>{
        for (const {kind,clip} of clips) put(clip,names[kind])
        // A pre-existing camera track may have been moved behind the screen.
        const layer = kind => track(p,clips.find(c=>c.kind===kind)?.clip.id)
        const camera = layer('camera'), screen = layer('screen')
        if (camera && screen && p.tracks.indexOf(camera)>p.tracks.indexOf(screen)) {
          p.tracks.splice(p.tracks.indexOf(camera),1)
          p.tracks.splice(p.tracks.indexOf(screen),0,camera)
        }
      })
      // Preserve intentional mixer choices when recording into an existing
      // lane, but explain why a successful take may be inaudible.
      const levels=trackLevels(p)
      for(const {kind,clip} of clips)if(clip.kind==='audio'&&!levels.get(track(p,clip.id)))
        errors.push(names[kind]+' recorded. Check mute and solo in the Audio mixer to hear it.')
      leave()
      notify(errors.join(' ') || 'Take added to the timeline.')
    } catch (error) {
      adding = discard = false
      setup(error.message)
    }
  }
  setup()
}

const styles = [
  {padding:.10,minGap:.22}, {padding:.18,minGap:.35}, {padding:.26,minGap:.55}
]
function complement(ranges, length) {
  let at=0
  const other=[]
  for (const [a,b] of ranges) {
    if (a>at) other.push([at,a])
    at=b
  }
  if (at<length) other.push([at,length])
  return other
}

export function autoPanel(api) {
  const {p,f,selected,modal,title,commit,notify} = api
  const el = id => modal.querySelector('#'+id)
  const options = all(p).filter(c=>canUseAudio(p,c))
  const current = options.filter(c=>c.start<=f && end(c)>f)
  let choice = options.find(c=>c.id===selected?.id) ||
    current.find(c=>c.kind==='audio') || current[0] || options.find(c=>c.kind==='audio') || options[0]
  let style = 1, request, player
  function stopAudio() {
    if (player) { player.stop(); player.disconnect(); player=null }
  }
  const {leave,detach} = lifecycle(api,()=>{request?.abort();stopAudio()})
  function setup(message = '') {
    if (!choice) {
      title('Edit pauses', `
        <p>${p.interview?'Open the interview index to relink the original recording, or add a spoken audio clip.':'Add a spoken audio clip or a video with sound. Take One finds speech on your device and suggests pauses you can remove.'}</p>
        <footer><button id="cancelEdit">Close</button><button class="primary" id="voiceOver">Record voice-over</button></footer>`)
      el('cancelEdit').onclick = leave
      el('voiceOver').onclick = () => { detach(); recordPanel(api,true) }
      return
    }
    title('Edit pauses', `
      <p>Find speech in one clip and review the pauses. Your audio stays on this device.</p>
      <label class="row">Source<select id="sourceClip"></select></label>
      <label class="row">Pacing<select id="pace">
        <option>Tight</option><option>Balanced</option><option>Relaxed</option></select></label>
      <small id="rule"></small>
      <p role="status" id="status"></p>
      <footer><button id="cancelEdit">Cancel</button><button class="primary" id="analyse">Find pauses</button></footer>`)
    const select = el('sourceClip')
    for (const clip of options) select.add(new Option(clip.name+' · '+frameText(clip.start),clip.id))
    select.value = choice.id
    select.onchange = () => { choice=options[select.selectedIndex];el('status').textContent='' }
    const pace = el('pace')
    pace.selectedIndex = style
    pace.onchange = () => {
      style = pace.selectedIndex
      const s=styles[style]
      el('rule').textContent = 'Keep '+Math.round(1000*s.padding)+' ms around speech. Suggest gaps longer than '+Math.round(1000*s.minGap)+' ms after padding.'
    }
    pace.onchange()
    el('status').textContent = message
    el('cancelEdit').onclick = leave
    el('analyse').onclick = analyse
  }
  async function analyse() {
    request = new AbortController()
    const {signal} = request
    title('Finding speech', '<progress max="1" aria-label="Finding speech"></progress><footer><button id="cancelEdit">Cancel</button></footer>')
    el('cancelEdit').onclick = leave
    try {
      const bar = modal.querySelector('progress')
      let read=0
      const [{clip,buffer:buf}] = await clipAudio(p,[choice],{signal,
        progress:(_,value)=>{if(!signal.aborted)bar.value=read=value*.5}})
      const sampleRate=buf.sampleRate
      const offset=Math.round(clip.off*sampleRate/FPS)
      const limit=Math.min(buf.length,Math.round((clip.off+clip.len)*sampleRate/FPS))
      const input = {
        numberOfChannels:buf.numberOfChannels, sampleRate, length:Math.max(0,limit-offset),
        getChannelData:i=>buf.getChannelData(i).subarray(offset,limit)
      }
      const result = await detectSpeech(input,{...styles[style],signal,
        onProgress:v=>{if (!signal.aborted) bar.value=read+(1-read)*v}})
      if (signal.aborted) return
      // The detector sees only the edited samples and returns clip-relative times.
      // A video may end after its audio stream. Preserve any unanalysed tail.
      const len = Math.min(choice.len,Math.ceil(input.length*FPS/sampleRate))
      const keep = speechPlan(p,{...choice,off:0,len},result.segments,0)
      if (!keep.length) return setup('No clear speech found. Try another clip. No changes made.')
      const cuts = complement(keep,duration(p))
      if (!cuts.length) return setup('No long pauses found. Try tighter pacing or another clip.')
      review(cuts,buf,clip.off)
    } catch(error) {
      if (!signal.aborted) setup(error.message)
    }
  }
  function review(cuts,buf,offset) {
    title('Review pauses', `
      <p id="summary" aria-live="polite"></p>
      <p>Checked ranges will be removed from <strong>every track</strong>. Later clips move together. You can undo this edit.</p>
      <div class="row"><label class="check" style="margin:0"><input id="allPauses" type="checkbox" checked>All pauses</label><small>Preview source audio</small></div>
      <div id="pauses" style="max-height:32vh;overflow:auto"></div>
      <footer><button id="back">Back</button><button id="cancelEdit">Cancel</button><button class="primary" id="apply">Apply cuts</button></footer>`)
    el('cancelEdit').onclick = leave
    el('back').onclick = () => { stopAudio(); setup() }
    const include = cuts.map(()=>true)
    const selectAll = el('allPauses')
    const chosen = () => cuts.filter((_,i)=>include[i])
    function summary() {
      const selected = chosen()
      const removed = selected.reduce((sum,[start,end])=>sum+end-start,0)
      selectAll.checked = selected.length===cuts.length
      selectAll.indeterminate = selected.length>0 && selected.length<cuts.length
      el('apply').disabled = !selected.length
      el('summary').textContent = selected.length+' of '+cuts.length+' selected · '+seconds(removed)+' shorter'
    }
    for (const [i,[a,b]] of cuts.entries()) {
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML = '<label class="check" style="margin:0"><input type="checkbox" checked><code></code></label><button class="outline">Play</button>'
      const box = row.querySelector('input'), button = row.querySelector('button')
      row.querySelector('code').textContent = frameText(a)+' · '+seconds(b-a)
      box.onchange = () => { include[i] = box.checked; summary() }
      button.setAttribute('aria-label','Preview pause at '+frameText(a))
      button.onclick = () => {
        const playing = button.textContent==='Stop'
        stopAudio()
        if (playing) return
        const ctx = audioContext()
        ctx.resume().catch(()=>{})
        const first = Math.max(choice.start,a-10), last = Math.min(end(choice),b+10)
        const node = ctx.createBufferSource()
        player = node
        node.buffer = buf
        node.connect(ctx.destination)
        button.textContent='Stop'
        node.onended = () => {
          button.textContent='Play'
          node.disconnect()
          if (node===player) player=null
        }
        node.start(0,(first-choice.start+offset)/FPS,(last-first)/FPS)
      }
      el('pauses').append(row)
    }
    selectAll.onchange = () => {
      include.fill(selectAll.checked)
      for (const box of el('pauses').querySelectorAll('input')) box.checked=selectAll.checked
      summary()
    }
    summary()
    el('apply').onclick = () => {
      const ranges = chosen()
      if (!ranges.length) return
      const keep = complement(ranges,duration(p))
      commit(()=>cutRanges(p,keep))
      leave()
      notify('Removed '+ranges.length+(ranges.length===1?' pause.':' pauses.'))
    }
  }
  setup()
}
