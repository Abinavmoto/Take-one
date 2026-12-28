import {FPS,clamp,end,frameText,modelDefaults} from './edit.js'
import {ingest,media,prepare,draw,silentVideoNote} from './media.js'
import {examples,subjects,intent,assembly,draft,audioPlan,durationOf,frameProject} from './director-plan.js'
import {analyzeSources} from './analyze.js'
import {loadScorer} from './score.js'
import {modelCached,recognize} from './transcribe-engine.js'
import {localModel,suggest} from './director-ai.js'
import {renderModel} from './model.js'
import {icon} from './icons.js'
import {interviewPanel} from './interview.js'
import {resolveImport,relayUrl,setRelayUrl,autoTranscribe,setAutoTranscribe,classifyUrl} from './url-import.js'

const sec=f=>+(f/FPS).toFixed(2)
const clock=f=>frameText(f).slice(3,8)
const formats={both:'YouTube + X',wide:'YouTube · 16:9',tall:'X · 9:16'}
const modes={orbit:'Orbit',zoom:'Push in',explode:'Exploded view',still:'Locked'}
const formatName={wide:'16:9',tall:'9:16',both:'16:9 + 9:16'}
let resumed

export function openDirector(api){
  const {modal,title,esc}=api
  const $=id=>modal.querySelector('#'+id)
  const options=(map,value)=>Object.entries(map).map(([k,v])=>`<option value="${esc(k)}" ${value===k?'selected':''}>${esc(v)}</option>`).join('')
  const newest=[...media.values()].reverse()
  const cfg=resumed||{brief:api.p.director?.brief||(newest.some(a=>a.kind!=='audio')?examples[3]:examples[0])[1],
    seconds:api.p.director?Math.min(180,Math.max(3,Math.round(Math.max(0,...api.p.tracks.flatMap(t=>t.clips.map(end)))/FPS))):newest.some(a=>a.kind!=='audio')?30:60,
    format:api.p.delivery||'both',subject:'auto',labels:true,script:'',trim:false,transcribe:false,language:'en',
    audio:newest.find(a=>a.kind==='audio')?.id||newest.find(a=>a.audio)?.id||'',
    ids:new Set(newest.map(a=>a.id)),llm:false}
  if(!resumed&&intent(cfg.brief).trim)cfg.trim=true
  resumed=null
  let request,disposed=false,scenes=[],assets=[],analysis=[],cues=[],sound=[],plan,notes=[],engine='',index=0,portrait=false,previewToken=0
  let chain=Promise.resolve()
  modal.classList.add('director')
  function leave(){
    request?.abort();disposed=true;previewToken++
    modal.classList.remove('director')
    modal.oncancel=modal.onclose=null
  }
  function cancel(){
    leave();api.close();api.refresh()
  }
  modal.oncancel=e=>{e.preventDefault();cancel()}
  modal.onclose=()=>{if(!modal.open&&!disposed){leave();api.refresh()}}
  function shell(stage,body,footer){
    title('Create with AI',`<div class="dTop"><strong>${icon('spark')} Create with AI</strong>
    <span class="dStep">${stage}</span><button id="dQuit" aria-label="Close creator">✕</button></div>
    ${body}<footer>${footer}</footer>`)
    $('dQuit').onclick=cancel
    modal.scrollTop=0
  }
  function record(voice){
    resumed=cfg
    const before=new Set(media.keys())
    leave()
    modal.addEventListener('close',()=>{
      if(modal.open)return
      for(const a of media.values())if(!before.has(a.id)){
        cfg.ids.add(a.id)
        if(a.kind==='audio'&&(!cfg.audio||/voice|mic/i.test(a.name)))cfg.audio=a.id
      }
      openDirector(api)
    },{once:true})
    api.record(voice)
  }
  function setup(message=''){
    shell('01 / Brief',`<div class="dBrief">
      <div class="dForm">
        <h3>Build a new storyboard</h3>
        <p>Review the scenes before opening a new timeline. To cut an existing interview, use <button id="dInterview">Interviews →</button></p>
        <textarea id="brief" aria-label="Describe your video" maxlength="1400" placeholder="Describe the story, duration and format.">${esc(cfg.brief)}</textarea>
        <div class="dPrompts">${examples.map(([k],i)=>`<button data-example="${i}">${k}</button>`).join('')}</div>
        <div class="dGrid"><label>Visuals<select id="subject">${options({auto:'From brief',...subjects},cfg.subject)}</select></label>
          <label>Seconds<input id="seconds" type="number" min="3" max="180" value="${cfg.seconds}"></label>
          <label>Delivery<select id="format">${options(formats,cfg.format)}</select></label></div>
        <div class="dMedia"><strong>Source files</strong><span class="push"></span>
         <button id="dRecord">Record</button><button id="dVoice">Voice-over</button>
         <button id="browse">+ Import</button>
         <button id="dPaste">Paste a link</button>
         <input type="file" hidden multiple id="dFiles" accept="image/*,audio/*,video/*,.obj,.mtl,.glb,.gltf,.step,.stp"></div>
        <div id="dLinkBox" hidden>
          <label class="row">Link<input id="dUrl" type="url" placeholder="YouTube, X or direct media URL" spellcheck="false"></label>
          <label class="row">Relay URL<input id="dRelay" type="url" placeholder="Optional relay" spellcheck="false"></label>
          <p class="tip" id="dRights" hidden>Import only YouTube videos you own or have rights to.</p>
          <label class="check"><input id="dAutoAsr" type="checkbox"> Transcribe after import</label>
          <p role="alert" id="dLinkError"></p>
          <button id="dImportUrl">Import link</button>
        </div>
        <div id="dAssets"></div>
        <div id="dLong" hidden><p>Long recordings provide picture only in a storyboard. Use Interviews to keep the original sound and search the transcript.</p>
          <button class="outline" id="dIndexLong">Open recording in Interviews</button></div>
        <div id="dSound" hidden><label class="row">Audio track<select id="dAudio"></select></label>
         <div id="dOptions"><label><input type="checkbox" id="trim"> Trim pauses</label>
         <label><input type="checkbox" id="asr"> Transcribe</label></div>
         <label class="row" id="dLanguageRow">Speech language<select id="dLanguage"><option value="en">English</option><option value="ta">தமிழ் · Tamil</option></select></label>
         <small id="packNote"></small></div>
        <details id="dScriptBox" ${cfg.script?'open':''}><summary>Use your own script</summary>
         <textarea id="dScript" aria-label="Script" maxlength="3100" placeholder="One short caption per scene. Up to 24 lines.">${esc(cfg.script)}</textarea></details>
        <label class="dToggle"><input id="dLabels" type="checkbox"> Add scene captions and highlight keywords</label>
        <label class="dToggle" id="modelChoice" hidden><input type="checkbox" id="useModel"> Use the installed browser AI to refine this draft</label>
        <div role="alert" class="dWarn" id="dError"></div>
      </div>
      <div class="dSample">
        <div class="dOver"><small id="sourceLabel"></small><code id="runLength"></code></div>
        <canvas id="concept" width="700" height="560" aria-label="Visual concept"></canvas>
        <div class="dCaption"><strong id="conceptName"></strong><p id="conceptNote"></p></div>
      </div></div>`,
      `<span class="dFoot">Media stays on this device</span><button id="dExit">Studio</button><button class="primary" id="buildScenes">Build storyboard →</button>`)
    $('dError').textContent=message
    $('brief').focus({preventScroll:true})
    $('dExit').onclick=cancel
    $('dVoice').onclick=()=>record(true);$('dRecord').onclick=()=>record(false)
    $('dScript').oninput=e=>{
      cfg.script=e.target.value
      $('useModel').disabled=!!cfg.script.trim()
    }
    $('useModel').disabled=!!cfg.script.trim()
    $('useModel').title='Your script takes priority over generated captions.'
    const modelToggle=$('modelChoice')
    localModel().then(available=>{
      if(modelToggle.isConnected)modelToggle.hidden=!available
      if(!available)cfg.llm=false
    })
    for(const [id,key] of [['trim','trim'],['asr','transcribe'],['dLabels','labels'],['useModel','llm']]){
      $(id).checked=cfg[key];$(id).onchange=e=>{cfg[key]=e.target.checked}
    }
    let last
    const picture=()=>{
      const subject=cfg.subject==='auto'?intent(cfg.brief).subject:cfg.subject
      const asset=[...media.values()].find(a=>cfg.ids.has(a.id)&&a.kind!=='audio')
      $('runLength').textContent=cfg.seconds+' s · '+formatName[cfg.format]
      $('conceptName').textContent=subject==='media'?asset?.name||'Add your footage':subjects[subject]
      $('sourceLabel').textContent=subject==='media'?'Source preview':'Blood 3D  /  Preview'
      $('conceptNote').textContent=subject==='media'?'Choose local footage for shot selection. Review the suggested framing before editing.':
        'Editable parts, camera moves and highlighted captions. Add footage to mix in real shots.'
      const settings=intent(cfg.brief)
      const key=subject+(asset?.id||'')+settings.gears.join('/')+':'+settings.turns
      if(key===last)return
      last=key
      if($('dError').dataset.form){$('dError').textContent='';delete $('dError').dataset.form}
      const canvas=$('concept'),ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
      ctx.clearRect(0,0,w,h)
      if(subject==='media'&&!asset){
        ctx.strokeStyle='#53535c';ctx.lineWidth=2;ctx.setLineDash([9,9]);ctx.strokeRect(92,138,516,282)
        ctx.setLineDash([]);ctx.fillStyle='#c5c5ce';ctx.font='500 27px sans-serif';ctx.textAlign='center';ctx.fillText('Record or import a clip',w/2,h/2);return
      }
      const img=subject==='media'&&(asset.video||asset.image)
      if(img){
        const iw=img.videoWidth||img.width,ih=img.videoHeight||img.height,k=Math.min(w/iw,h/ih)
        ctx.drawImage(img,(w-iw*k)/2,(h-ih*k)/2,iw*k,ih*k);return
      }
      try{renderModel(ctx,w,h,.4,{...modelDefaults,orbit:subject==='spring'?72:subject==='gear'?-17:-20,tilt:16,zoom:subject==='gear'?1.32:1.11,speed:subject==='crank'?.32:0,explode:0,
        ...(subject==='media'?{mesh:asset.mesh}:subject==='crank'?{}:{design:assembly(subject,0,settings)})},true)}
      catch(e){$('dError').textContent=e.message;$('dError').dataset.form='1'}
    }
    function updatePrompt(){
      cfg.brief=$('brief').value
      const info=intent(cfg.brief)
      if(info.seconds)$('seconds').value=cfg.seconds=info.seconds
      if(info.format)$('format').value=cfg.format=info.format
      $('trim').checked=cfg.trim=info.trim
      picture()
    }
    $('brief').oninput=updatePrompt
    for(const b of modal.querySelectorAll('[data-example]'))b.onclick=()=>{
      $('subject').value=cfg.subject='auto'
      $('trim').checked=cfg.trim=false
      $('brief').value=examples[b.dataset.example][1];updatePrompt()
    }
    for(const key of ['subject','seconds','format'])$(key).oninput=e=>{cfg[key]=key==='seconds'?+e.target.value:e.target.value;picture()}
    const openInterview=asset=>{leave();interviewPanel(api,asset)}
    const syncAudio=()=>{
      const videos=[...media.values()].filter(a=>a.kind==='video'&&cfg.ids.has(a.id))
      const long=videos.find(a=>a.rangeAudio&&!a.audio)
      $('dLong').hidden=!long
      $('dInterview').onclick=()=>openInterview(long||videos[0])
      $('dIndexLong').onclick=()=>openInterview(long)
      const items=[...media.values()].filter(a=>cfg.ids.has(a.id)&&a.audio)
      if(!items.some(a=>a.id===cfg.audio))cfg.audio=''
      $('dSound').hidden=!items.length
      $('dAudio').innerHTML=options({'':'Silent',...Object.fromEntries(items.map(a=>[a.id,a.name]))},cfg.audio)
      $('dOptions').hidden=$('dLanguageRow').hidden=$('packNote').hidden=!cfg.audio
      picture()
    }
    $('dAudio').onchange=e=>{cfg.audio=e.target.value;syncAudio()}
    const note=$('packNote'),language=$('dLanguage')
    language.value=cfg.language||'en'
    language.onchange=async()=>{
      const value=cfg.language=language.value
      const name=value==='ta'?'Tamil':'English',size=value==='ta'?149:47
      note.textContent='Transcription downloads a '+size+' MB '+name+' pack on first use. Audio stays on this device.'
      if(await modelCached(value)&&language.isConnected&&language.value===value)note.textContent=name+' pack available offline.'
    }
    language.onchange()
    function sourceList(){
      const list=$('dAssets')
      list.innerHTML=media.size?[...media.values()].map(a=>`<label><input type="checkbox" data-source="${esc(a.id)}" ${cfg.ids.has(a.id)?'checked':''}><span>${esc(a.name)}</span><small>${a.kind} ${a.video||a.audio?sec(a.len)+'s':''}</small></label>`).join(''):'<small>Optional for 3D. Import footage, voice, images, an OBJ or a STEP file.</small>'
      for(const c of list.querySelectorAll('input'))c.onchange=()=>{
        const id=c.dataset.source
        if(c.checked){cfg.ids.add(id);if(!cfg.audio&&media.get(id)?.audio)cfg.audio=id}
        else cfg.ids.delete(id)
        syncAudio()
      }
      syncAudio()
    }
    sourceList()
    $('browse').onclick=()=>$('dFiles').click()
    $('dPaste').onclick=()=>{
      $('dLinkBox').hidden=!$('dLinkBox').hidden
      $('dRelay').value=relayUrl()
      $('dAutoAsr').checked=autoTranscribe()||cfg.transcribe
      $('dUrl').focus()
    }
    $('dUrl').oninput=()=>{$('dRights').hidden=classifyUrl($('dUrl').value).kind!=='youtube'}
    $('dImportUrl').onclick=async()=>{
      const build=$('buildScenes'),body=modal.querySelector('.dBrief')
      setRelayUrl($('dRelay').value)
      setAutoTranscribe($('dAutoAsr').checked)
      if($('dAutoAsr').checked)cfg.transcribe=true
      $('dLinkError').textContent=''
      build.disabled=body.inert=true
      try{
        const resolved=await resolveImport($('dUrl').value,{relay:$('dRelay').value})
        const file=new File([resolved.blob],resolved.filename||'download.mp4',{type:resolved.blob.type||'video/mp4'})
        const a=await ingest(file,file.name)
        cfg.ids.add(a.id)
        if(a.audio&&(!cfg.audio||a.kind==='audio'))cfg.audio=a.id
        if(resolved.captions?.[0]?.srt){
          cfg.script=resolved.captions[0].srt.replace(/\d+\n\d\d:\d\d:\d\d,\d{3} --> .*\n/g,'').trim().slice(0,3100)
          cfg.transcribe=false
        }
        sourceList()
      }catch(err){$('dLinkError').textContent=err.message}
      if(disposed){api.refresh();return}
      build.disabled=body.inert=false
    }
    $('dFiles').onchange=async e=>{
      const errors=[]
      const build=$('buildScenes'),body=modal.querySelector('.dBrief')
      build.disabled=body.inert=true;build.textContent='Importing…'
      const files=[...e.target.files],libraries=[]
      for(const file of files)if(/\.mtl$/i.test(file.name)&&file.size<=1048576)
        libraries.push({name:file.name,text:await file.text()})
      for(const file of files){
        if(disposed)break
        if(/\.mtl$/i.test(file.name))continue
        try{
          const a=await ingest(file,file.name,0,undefined,undefined,libraries,message=>{if(!disposed)build.textContent=message})
          cfg.ids.add(a.id)
          if(a.audio&&(!cfg.audio||a.kind==='audio'))cfg.audio=a.id
          const silent=silentVideoNote(a)
          if(silent)errors.push(a.name+' has no decoded sound.')
          if(a.missingMTL)errors.push(a.name+' needs '+a.missingMTL+' for its original colors.')
        }catch(err){errors.push(err.message)}
      }
      if(disposed){api.refresh();return}
      e.target.value='';build.disabled=body.inert=false;build.textContent='Build storyboard →'
      $('dError').textContent=errors.join(' ');sourceList()
    }
    $('buildScenes').onclick=build
  }


  async function build(){
    if(!cfg.brief.trim()){$('dError').textContent='Describe your video or choose an example.';return}
    if(!Number.isInteger(cfg.seconds)||cfg.seconds<3||cfg.seconds>180){$('dError').textContent='Choose 3 to 180 whole seconds.';return}
    const hit=intent(cfg.brief)
    plan={...hit,...cfg,subject:cfg.subject==='auto'?hit.subject:cfg.subject}
    assets=[...media.values()].filter(a=>cfg.ids.has(a.id))
    request=new AbortController()
    const {signal}=request
    shell('02 / Planning','<div class="dWait"><h3>Building your edit</h3><progress></progress><p id="dProgress" role="status">Reading the brief…</p></div>',
      '<button id="abortPlan">Back to brief</button>')
    $('abortPlan').onclick=()=>{request.abort();setup()}
    const progress=msg=>{if(!signal.aborted&&$('dProgress'))$('dProgress').textContent=msg}
    notes=[];cues=[]
    try{
      if(plan.subject!=='media')assembly(plan.subject,0,plan)
      const voice=assets.find(a=>a.id===cfg.audio)
      analysis=await analyzeSources(assets.filter(a=>a.kind!=='audio'||a===voice).map(a=>a.id),{mode:hit.mode,signal,progress})
      signal.throwIfAborted()
      const result=analysis.find(a=>a.id===cfg.audio)
      for(const r of analysis)if(r.warning)notes.push(r.warning)
      sound=audioPlan(voice,result,cfg.trim,180*FPS)
      if(voice&&cfg.trim&&!result?.speech.length)notes.push('No clear speech detected. Pauses kept.')
      scenes=draft(plan,assets,analysis)
      if(cfg.transcribe&&voice){
        const clips=audioPlan(voice,result,cfg.trim,cfg.seconds*FPS)
        const words=await recognize(clips.map(clip=>({clip,buffer:voice.audio})),{language:cfg.language,signal,width:cfg.format==='wide'?42:28,progress})
        cues=words.cues
        if(!cues.length)notes.push('No words recognized. Check the recording.')
      }
      const scored=assets.some(a=>a.image||a.video)?(await loadScorer()).backend+' shot ranking':''
      engine=['Local planner',scored].filter(Boolean).join(' · ')
      if(cfg.llm&&!cfg.script.trim()){
        progress('Writing captions with the on-device model…')
        try{
          const ai=await suggest(scenes,plan,analysis,cues,signal)
          scenes=ai.scenes
          engine=[ai.images?'Browser AI + samples':'Browser AI',scored].filter(Boolean).join(' · ')
          notes.push('Check generated wording against your source.')
        }catch(e){
          signal.throwIfAborted()
          notes.push('Browser AI unavailable or incomplete. Using the local draft.')
        }
      }
      signal.throwIfAborted()
      if(plan.labels&&plan.subject==='media'&&!cfg.script.trim()&&engine.startsWith('Local'))notes.push('Captions use file names or your brief. Edit the lines below.')
      index=0;portrait=cfg.format==='tall';review()
    }catch(e){
      if(!signal.aborted)setup(e.message||'Could not build these scenes.')
    }
  }
  function movie(){return frameProject(plan,scenes,assets,sound,cues)}
  function review(){
    const audioEnd=sound.length?end(sound.at(-1)):0
    shell('02 / Storyboard',`<div class="dBoard">
      <div class="dMonitor">
        <div class="dMedia"><strong>Shot preview</strong><span class="push"></span>
        <button aria-pressed="${!portrait}" id="showWide">16:9</button>
        <button aria-pressed="${portrait}" id="showTall">9:16</button></div>
        <div id="dFrame"><canvas id="dShot" width="640" height="360"></canvas></div>
        <div class="dMedia"><code id="dPosition"></code><input type="range" step="1" id="dScrub" min="0" aria-label="Preview frame"></div>
        <label>Project title<input type="text" id="movieName" maxlength="65" value="${esc(plan.title||subjects[plan.subject])}"></label>
        <div id="dDetails"></div><div id="reviewNote" role="status" class="dWarn"></div>
        <small>${esc(engine)} · ${formatName[plan.format]}</small>
      </div>
      <div class="dScenes"><div class="dMedia"><strong id="dCount"></strong><span class="push"></span><button id="addScene">+ Shot</button></div>
        <div id="sceneList"></div>
        ${cues.length?`<details><summary>Review transcript · ${cues.length} captions</summary><div id="dCues"></div></details>`:''}
        </div></div>`,
      `<span class="dFoot">Keeps the last edit in File → Restore previous edit</span><button id="revise">Back</button><button class="primary" id="applyPlan">Open in Studio →</button>`)
    $('movieName').oninput=e=>plan.title=e.target.value
    $('revise').onclick=()=>{previewToken++;setup()}
    $('showWide').onclick=()=>changeView(false)
    $('showTall').onclick=()=>changeView(true)
    function changeView(tall){
      portrait=tall
      $('showWide').setAttribute('aria-pressed',!tall);$('showTall').setAttribute('aria-pressed',tall)
      preview(+$('dScrub').value)
    }
    $('dScrub').oninput=e=>{
      const f=+e.target.value
      let start=0
      index=scenes.findIndex(s=>(start+=s.len)>f)
      if(index<0)index=scenes.length-1
      selectRow();preview(f)
    }
    function preview(at){
      const pos=durationOf(scenes.slice(0,index))
      const f=at??pos+Math.floor(scenes[index].len*.52)
      const canvas=$('dShot'),token=++previewToken
      $('dScrub').value=f;$('dPosition').textContent=frameText(f).slice(3)
      if(durationOf(scenes)>5400)return
      chain=chain.then(async()=>{
        if(token!==previewToken||disposed||!canvas.isConnected)return
        const p=movie();p.tall=portrait
        await prepare(p,f)
        if(token!==previewToken||disposed||!canvas.isConnected)return
        canvas.width=portrait?360:640;canvas.height=portrait?640:360
        draw(canvas.getContext('2d'),p,f)
      }).catch(e=>{if(token===previewToken&&$('reviewNote'))$('reviewNote').textContent=e.message})
    }
    function selectRow(){
      for(const el of modal.querySelectorAll('.dScene'))el.classList.toggle('selected',+el.dataset.n===index)
    }
    function refresh(){
      const len=durationOf(scenes)
      if(plan.subject!=='media')assembly(plan.subject,0,plan)
      const voice=assets.find(a=>a.id===cfg.audio)
      $('dScrub').max=len-1
      $('dCount').textContent=scenes.length+' shots · '+sec(len)+' s'
      $('addScene').disabled=scenes.length>=24||len>=5400
      const warn=[...notes]
      if(len>5400)warn.unshift('Shorten the storyboard to 180 seconds or less.')
      if(voice&&audioEnd>len)warn.unshift('The edit ends '+sec(audioEnd-len)+' s before the audio. Extend shots to keep the ending.')
      if(voice&&audioEnd<len)warn.push('The last '+sec(len-audioEnd)+' s will be silent.')
      if(scenes.some(s=>{const a=assets.find(a=>a.id===s.visual);return a?.kind==='video'&&s.len+s.off>a.len&&a.id!==voice?.id}))warn.push('Short shots will repeat to fill the selected duration.')
      if(cues.length&&len>cfg.seconds*FPS)warn.push('Rebuild for transcript coverage beyond the original duration.')
      $('reviewNote').textContent=warn.join(' ')
      $('dDetails').textContent=voice?'Audio · '+voice.name+' · '+sec(Math.min(audioEnd,len))+' s used'+(cfg.trim&&audioEnd<voice.len&&audioEnd<5400?' · '+sec(voice.len-audioEnd)+' s trimmed':''):'Silent draft · Add a voice-over in Studio.'
      $('applyPlan').disabled=len>5400
      selectRow();preview()
    }
    const visuals={gear:'Gear pair',crank:'Slider–crank',spring:'Spring guide',...Object.fromEntries(assets.filter(a=>a.kind!=='audio').map(a=>[a.id,a.name]))}
    function list(){
      let at=0
      $('sceneList').innerHTML=scenes.map((s,i)=>{
        const time=clock(at);at+=s.len
        const asset=assets.find(a=>a.id===s.visual)
        const file=asset&&asset.kind!=='model'
        const cuts=file?{zoom:'Push in',still:'Locked'}:asset?{...modes,explode:undefined}:modes
        return `<section class="dScene" data-n="${i}">
          <div class="dLine">
          <button class="dSelect" title="Preview shot">${String(i+1).padStart(2,'0')} <code>${time}</code></button>
          <select aria-label="Shot ${i+1} visual" class="dVisual">${options(visuals,s.visual)}</select>
          <input type="number" min="0.1" step="0.1" max="180" value="${sec(s.len)}" class="dSec" aria-label="Shot ${i+1} seconds"> s
          <button class="dUp" title="Move up" ${i?'':'disabled'}>↑</button><button class="dDown" title="Move down" ${i===scenes.length-1?'disabled':''}>↓</button><button class="dRemove" title="Delete shot" ${scenes.length===1?'disabled':''}>×</button>
          </div>
          ${plan.labels?`<input type="text" class="dLineText" aria-label="Shot ${i+1} caption" maxlength="128" value="${esc(s.line)}">`:''}
          <div class="dLine">
          <select class="dMotion" aria-label="Shot ${i+1} motion">${options(Object.fromEntries(Object.entries(cuts).filter(([,v])=>v)),s.motion)}</select>
          ${plan.labels?`<input class="dKey" type="text" aria-label="Highlight" placeholder="Highlight" maxlength="40" value="${esc(s.key)}">`:''}
          ${asset?.kind==='video'?(asset.id===cfg.audio||asset.take&&asset.take===sound[0]?.take)?'<small>Audio sync</small>':`<label>In <input class="dIn" aria-label="Source seconds" type="number" step=".1" min="0" max="${sec(asset.len-1)}" value="${sec(s.off)}"></label>`:''}
          </div></section>`
      }).join('')
      for(const row of modal.querySelectorAll('.dScene')){
        const i=+row.dataset.n,s=scenes[i],el=c=>row.querySelector('.'+c)
        row.onfocusin=()=>{if(index!==i){index=i;selectRow();preview()}}
        el('dSelect').onclick=()=>{index=i;refresh()}
        el('dVisual').onchange=e=>{
          s.visual=e.target.value;s.off=0;s.focus=[.5,.5]
          if(assets.some(a=>a.id===s.visual))s.motion='zoom'
          index=i;list()
        }
        el('dSec').onchange=e=>{
          s.len=clamp(Math.round((+e.target.value||1)*FPS),3,5400)
          e.target.value=sec(s.len)
          let pos=0
          for(const label of modal.querySelectorAll('.dSelect code')){label.textContent=clock(pos);pos+=scenes[+label.closest('.dScene').dataset.n].len}
          refresh()
        }
        if(el('dIn'))el('dIn').onchange=e=>{
          s.off=clamp(Math.round(+e.target.value*FPS),0,assets.find(a=>a.id===s.visual).len-1)
          e.target.value=sec(s.off);refresh()
        }
        for(const [cls,key] of [['dLineText','line'],['dKey','key'],['dMotion','motion']]){
          const input=el(cls)
          if(input)input.oninput=e=>{s[key]=e.target.value;index=i;refresh()}
        }
        for(const [c,d] of [['dUp',-1],['dDown',1]])el(c).onclick=()=>{
          scenes.splice(i,1);scenes.splice(i+d,0,s);index=i+d;list()
        }
        el('dRemove').onclick=()=>{scenes.splice(i,1);index=Math.min(i,scenes.length-1);list()}
      }
      refresh()
      if(matchMedia('(min-width:801px)').matches)$('sceneList').children[index]?.scrollIntoView({block:'nearest'})
    }
    $('addScene').onclick=()=>{
      const s=structuredClone(scenes[index])
      s.len=Math.min(150,5400-durationOf(scenes));s.line='';s.key=''
      scenes.splice(++index,0,s);list()
    }
    if(cues.length)for(const c of cues){
      const label=document.createElement('label'),input=document.createElement('input')
      label.textContent=clock(c.start)+(c.uncertain?' · review':'')
      input.type='text';input.value=c.text;input.maxLength=160
      input.oninput=()=>{c.text=input.value;preview(c.start)}
      label.append(input);$('dCues').append(label)
    }
    $('applyPlan').onclick=()=>{
      try{
        const next=movie()
        leave();api.applyDraft(next)
      }catch(e){if($('reviewNote'))$('reviewNote').textContent=e.message}
    }
    list()
  }
  setup()
}
