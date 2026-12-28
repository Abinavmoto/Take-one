import {lane,fit,insert} from './edit.js'
import {ttsVoices,ttsPack,ttsCached,speakScript} from './tts-engine.js'
import {captionClipsFromSpeech,voiceoverClip,captionLane} from './speech.js'
import {ingest} from './media.js'

export function ttsPanel(api){
  const {p,f,modal,commit,notify,title,close:dismiss}=api
  const get=id=>modal.querySelector('#'+id)
  let request,closed=false
  const previousWidth=modal.style.width
  modal.style.width='min(560px,94vw)'
  function cleanup(){
    if(closed)return
    closed=true
    request?.abort()
    modal.style.width=previousWidth
    modal.onclose=null
    modal.oncancel=null
  }
  function close(){cleanup();dismiss()}
  modal.oncancel=e=>{e.preventDefault();close()}
  modal.onclose=()=>{if(!modal.open)cleanup()}
  function setup(message=''){
    title('Generate voice-over',`
      <p>Paste a script or import a text file. Take One speaks it on this device and adds timed captions that match each phrase.</p>
      <label class="row">Voice<select id="ttsVoice" aria-label="Voice"></select></label>
      <label>Script<textarea id="ttsScript" rows="7" maxlength="8000" placeholder="Paste the narration for this video."></textarea></label>
      <label class="row">Import script<input type="file" id="ttsFile" accept=".txt,text/plain" aria-label="Import script"></label>
      <label class="check"><input id="ttsCaptions" type="checkbox" checked> Add timed caption clips</label>
      <p id="ttsAssets" class="tip"></p>
      <p class="tip">${ttsPack.note}</p>
      <p role="status" id="ttsStatus">${message}</p>
      <footer><button id="cancelTts">Cancel</button><button class="primary" id="startTts">Generate voice-over</button></footer>`)
    const voice=get('ttsVoice')
    for(const item of ttsVoices)voice.add(new Option(item.name,item.id))
    voice.value='af_heart'
    const refresh=async()=>{
      const ready=await ttsCached(voice.value)
      if(!voice.isConnected)return
      get('ttsAssets').textContent=(ready?
        'Kokoro voice pack is stored locally.':
        'First use downloads about 117 MB from jsDelivr and Hugging Face.')+
        ' Speech stays on this device. Generation is slower than realtime on a typical CPU.'
    }
    voice.onchange=refresh
    refresh()
    get('ttsFile').onchange=async()=>{
      const file=get('ttsFile').files[0]
      if(!file)return
      get('ttsScript').value=await file.text()
    }
    get('cancelTts').onclick=close
    get('startTts').onclick=()=>begin()
  }
  function place(track,clip){
    if(track&&fit(track,clip)){insert(p,clip,track.id);return track}
    const created=lane(track?.name||'Voice',clip.kind==='audio'?'audio':'text')
    created.clips=[clip]
    p.tracks.push(created)
    return created
  }
  async function begin(){
    const script=get('ttsScript').value
    const voice=get('ttsVoice').value
    const captions=get('ttsCaptions').checked
    request=new AbortController()
    title('Generating voice-over','<progress id="ttsProgress" max="1" value="0"></progress><p id="ttsPhase" role="status">Checking voice pack…</p><footer><button id="cancelTts">Cancel</button></footer>')
    get('cancelTts').onclick=close
    try{
      const spoken=await speakScript(script,{
        voice,signal:request.signal,
        progress:(message,fraction)=>{
          if(closed)return
          get('ttsPhase').textContent=message
          get('ttsProgress').value=fraction
        }
      })
      if(closed)return
      const asset=await ingest(spoken.wav,'Voice-over · '+voice+'.wav',spoken.duration,undefined,'audio')
      const start=f
      let selected
      commit(()=>{
        const audio=voiceoverClip(asset,spoken,{start})
        const voiceTrack=p.tracks.find(t=>t.type==='audio'&&!t.hidden&&t.name==='Voice')||
          p.tracks.find(t=>t.type==='audio'&&!t.hidden)
        place(voiceTrack,audio)
        selected=audio.id
        if(captions){
          const clips=captionClipsFromSpeech(spoken,{start})
          const textTrack=p.tracks.find(t=>t.type==='text'&&!t.hidden&&t.name==='Captions')
          if(textTrack&&clips.every(c=>fit(textTrack,c))){
            for(const clip of clips)insert(p,clip,textTrack.id)
          }else p.tracks.unshift(captionLane(clips))
        }
      })
      close()
      api.select?.(selected)
      notify('Added a '+spoken.duration.toFixed(1)+' s voice-over'+(captions?' and '+spoken.phrases.length+' caption clips.':'')+' Undo removes this edit.')
    }catch(e){
      if(!closed)setup(e.message||'Voice-over stopped. Try a shorter script.')
    }
  }
  setup()
}
