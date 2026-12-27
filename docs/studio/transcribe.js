import {end,all,frameText,lane,make,FPS} from './edit.js'
import {media,audioContext} from './media.js'
import {recognize,modelCached} from './transcribe-engine.js'

// The clip is a view of the source. Its in-point and timeline offset are
// handled separately so a trimmed recording creates correctly aligned cues.
export function transcribePanel(api) {
  const {p,f,selected,title,modal,commit,notify}=api
  const get=id=>modal.querySelector('#'+id)
  const candidates=all(p).filter(c=>media.get(c.src)?.audio)
  const under=candidates.filter(c=>c.start<=f&&f<end(c))
  let choice=candidates.find(c=>c.id===selected?.id)||under.find(c=>c.kind==='audio')||
    under[0]||candidates.find(c=>c.kind==='audio')||candidates[0]
  let request,player,closed=false
  const stop=()=>{if(player){player.stop();player.disconnect();player=null}}
  function cleanup(){
    if(closed)return
    closed=true
    request?.abort();stop();modal.onclose=null;modal.oncancel=null
  }
  function close(){cleanup();api.close()}
  modal.oncancel=e=>{e.preventDefault();close()}
  modal.onclose=()=>{if(!modal.open)cleanup()}
  function setup(message=''){
    if(!choice){
      title('Transcribe','<p>Import a spoken audio or video file, or record a voice-over first.</p><footer><button id="cancelTranscribe">Close</button></footer>')
      get('cancelTranscribe').onclick=close
      return
    }
    title('Transcribe',`
      <label class="row">Audio source<select id="transcribeSource" aria-label="Audio source"></select></label>
      <label class="check"><input id="transcribeTrack" type="checkbox"> Include all edited clips on this track</label>
      <p>English · Vosk Small. Recognition runs on this device. It may mishear technical terms or speech over machine noise. Review each line before adding captions.</p>
      <p id="asrAssets" class="tip"></p>
      <details id="localPack" hidden><summary>Use local speech files</summary>
      <p class="tip">Select both vosk.js and model.tar.gz from the verified Take One English pack.</p>
      <input type="file" multiple id="speechFiles" aria-label="Local English speech pack"></details>
      <p role="status" id="transcribeStatus"></p>
      <footer><button id="cancelTranscribe">Cancel</button><button class="primary" id="startTranscribe" disabled>Transcribe</button></footer>`)
    get('cancelTranscribe').onclick=close
    const source=get('transcribeSource')
    for(const c of candidates)source.add(new Option(c.name+' · '+frameText(c.start),c.id))
    source.value=choice.id
    const inTrack=()=>p.tracks.find(t=>t.clips.includes(choice)).clips.filter(c=>media.get(c.src)?.audio)
    const track=get('transcribeTrack')
    source.onchange=()=>{
      choice=candidates[source.selectedIndex]
      track.disabled=inTrack().length===1;track.checked=!track.disabled
    }
    source.onchange()
    get('transcribeStatus').textContent=message
    const start=get('startTranscribe')
    modelCached().then(ready=>{
      if(!start.isConnected)return
      get('asrAssets').textContent=ready?
        'English speech pack is stored locally. No audio upload.':
        'First use downloads a 47 MB English speech pack from jsDelivr and GitHub Pages. Cached when storage is available. No audio is uploaded.'
      get('localPack').hidden=ready
      get('speechFiles').onchange=()=>{start.textContent=get('speechFiles').files.length?'Transcribe locally':'Download & transcribe'}
      start.textContent=ready?'Transcribe':'Download & transcribe'
      start.disabled=false
    })
    start.onclick=()=>begin(track.checked?inTrack():[choice],[...get('speechFiles').files])
  }
  async function begin(clips,files){
    request=new AbortController()
    title('Transcribing','<progress id="transcribeProgress" max="1" value="0"></progress><p id="asrPhase" role="status">Checking speech pack…</p><footer><button id="cancelTranscribe">Cancel</button></footer>')
    get('cancelTranscribe').onclick=close
    try{
      const {cues,cached}=await recognize(clips.map(c=>({clip:c,buffer:media.get(c.src).audio})),{
        files,signal:request.signal,width:p.tall?29:42,
        progress:(message,fraction)=>{if(!closed){
          get('asrPhase').textContent=message
          get('transcribeProgress').value=fraction
        }}
      })
      if(closed)return
      if(!cues.length)return setup('No English words detected. Check the recording and try a clearer clip.')
      review(cues,cached)
    }catch(e){
      if(!closed)setup(e.message||'Recognition stopped. Try a shorter or clearer clip.')
    }
  }
  function review(cues,cached){
    title('Review captions',`
      <p id="captionCount"></p><p class="tip">Correct the text or clear a line to skip it. Flagged lines contain a low-confidence word.</p>
      <div id="transcribeReview" style="max-height:41vh;overflow:auto"></div>
      <label class="check" id="asrOverlap" hidden><input type="checkbox" id="asrHide"> Hide existing caption tracks that overlap</label>
      <small id="asrNotice"></small>
      <footer><button id="retryTranscribe">Back</button><button id="cancelTranscribe">Cancel</button>
      <button id="applyTranscription" class="primary">Add captions</button></footer>`)
    const overlaps=p.tracks.filter(t=>!t.hidden&&t.type==='text'&&t.clips.some(old=>
      cues.some(c=>c.start<end(old)&&end(c)>old.start)))
    get('asrOverlap').hidden=!overlaps.length
    const flagged=cues.filter(c=>c.uncertain).length
    get('captionCount').textContent=cues.length+' captions · '+flagged+' flagged'
    if(!cached)get('asrNotice').textContent='The speech pack could not be saved. Next use needs a download or local files.'
    get('cancelTranscribe').onclick=close
    get('retryTranscribe').onclick=()=>{stop();setup()}
    const fields=[]
    const apply=get('applyTranscription')
    for(const c of cues){
      const item=document.createElement('div')
      item.style.margin='0 4px 14px'
      item.innerHTML='<div class="row"><code></code><small></small><button class="outline">Listen</button></div><textarea rows="2" maxlength="600"></textarea>'
      const label=frameText(c.start)+' – '+frameText(c.start+c.len)
      item.querySelector('code').textContent=label
      if(c.uncertain){const flag=item.querySelector('small');flag.textContent='Check';flag.style.color='#ffba74'}
      const button=item.querySelector('button')
      button.onclick=()=>{
        const wasPlaying=button.textContent==='Stop'
        stop()
        if(wasPlaying)return
        const ctx=audioContext();ctx.resume().catch(()=>{})
        const src=ctx.createBufferSource()
        player=src;src.buffer=media.get(c.source.src).audio
        src.connect(ctx.destination);button.textContent='Stop'
        src.onended=()=>{button.textContent='Listen';src.disconnect();if(player===src)player=null}
        src.start(0,(c.source.off+c.start-c.source.start)/FPS,c.len/FPS)
      }
      const field=item.querySelector('textarea')
      field.value=c.text;field.setAttribute('aria-label','Caption at '+label)
      fields.push(field);field.oninput=()=>{apply.disabled=!fields.some(x=>x.value.trim())}
      get('transcribeReview').append(item)
    }
    apply.onclick=()=>{
      const t=lane('Transcript','text')
      t.clips=cues.flatMap((c,i)=>{
        const name=fields[i].value.trim()
        return name?[make('text',name,c.start,c.len,{size:52,y:35,color:'#ff594d',highlight:''})]:[]
      })
      if(!t.clips.length)return
      const hide=get('asrHide').checked
      commit(()=>{
        if(hide)for(const lane of overlaps)lane.hidden=true
        p.tracks.unshift(t)
      })
      close();api.select?.(t.clips[0].id)
      notify('Added '+t.clips.length+' captions on a new track. Undo removes this edit.')
    }
  }
  setup()
}
