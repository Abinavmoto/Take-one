import {identify,copyProject} from './projects.js'
import {projectPanel} from './project-panel.js'
import {workspace} from './workspace.js'
import {deleteSelection,duplicateSelection,groupPanel} from './groups.js'
import {mixerInspector} from './mixer.js'
import {changeView,list as interviewRecords} from './interview-store.js'
import {adaptAspect} from './framing.js'
import {meshFor} from './solid.js'
import {openMotion,motionPanel} from './motion.js'
import {interviewPanel} from './interview.js'
import {shortPanel} from './shorts.js'
import {lane,project,fit,insert,split,make,modelDefaults,active,evaluated,clamp,frameText,FPS,duration,end,clip,track,keyframe,parseSRT,parseScript,subtitles,all,hasSavedView} from './edit.js'
import {media,offline,relinkLocal,save,restore,prepare,draw,clearMedia,ingest,stopSound,startSound,wantsLibrary,silentVideoNote} from './media.js'
import {renderModel} from './model.js'
import {icons,icon} from './icons.js'
import {inspect,sync} from './inspector.js'
import {wireTimeline,timeline,needle,thumb,drag} from './timeline.js'
import {exportPanel} from './render.js'
import {playbackFrame} from './media.js'
import {gpuStatus,initializeGPU} from './gpu.js'
import {designPanel,enableDesign} from './designer.js'
import {openDirector} from './director.js'
import {designLesson} from './lesson.js'
import {transcribePanel} from './transcribe.js'
import {ttsPanel} from './tts.js'
import {recordPanel,autoPanel} from './record-panel.js'
import {installAutomation} from './automation.js'
import {resolveImport,relayUrl,setRelayUrl,autoTranscribe,setAutoTranscribe,importPanelMarkup,captionOfferMarkup,transcribeOfferMarkup,classifyUrl} from './url-import.js'

const automation=installAutomation()
icons()
const $=id=>document.getElementById(id)
const screen=$('screen'),ctx=screen.getContext('2d',{alpha:false})
const modal=$('modal'),narrow=matchMedia('(max-width:990px)')
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let p=project(),id=p.tracks[2].clips[0].id,f=0
let saving,toast,version=0,playing=false,loop=false,request,origin,initial,blocked=false
const undo=[],redo=[]
const api={
  get p(){return p},get f(){return f},get selected(){return clip(p,id)},get lane(){return track(p,id)},
  relinkInterview(asset,digest){
    if(!digest||asset.interviewDigest!==digest||p.interview?.digest!==digest)return
    const old=p.shortSource.src
    if(old!==asset.id&&!media.has(old)){
      offline.delete(old)
      for(const c of all(p))if(c.src===old)c.src=asset.id
      p.shortSource.src=asset.id
      persist()
    }
  },
  applyDraft(next){
    const current={...p};delete current.previous
    commit(()=>{
      p={...next,studio:current.studio,previous:current};f=0
      id=all(p).find(c=>c.kind!=='text')?.id
      $('zoom').value=1
    })
    close();pages.set('edit');hidePanels()
    notify('Draft ready. Undo or use File → Restore previous edit to go back.')
  },record:voice=>recordPanel(api,voice),
  commit,snapshot,put,select,seek,pause,modal,title,close,notify,refresh,esc,layer,recentInterview,flush,
  editDesign:()=>designPanel(api,true),timeline:()=>timeline(api),redraw:()=>{update();persist()}
}
const pages=workspace(api,{
  panels(page){
    hidePanels()
    if(narrow.matches){
      if(page==='audio')$('inspector').hidden=false
      else if(page!=='edit')$('library').hidden=false
    }
  },render:()=>{renderInspector();pages.refresh()},draw:update,
  queue:()=>interviewPanel(api,undefined,undefined,p.interview?.digest,true),
  copy:()=>duplicateProject().catch(e=>notify(e.message))
})
function renderInspector(){
  if(pages.name==='audio')mixerInspector(api)
  else inspect(api)
}
function notify(message){
  clearTimeout(toast)
  $('alert').textContent=message;$('alert').hidden=false
  toast=setTimeout(()=>$('alert').hidden=true,4800)
}
function title(heading,markup){
  pause()
  modal.innerHTML='<h2>'+esc(heading)+'</h2>'+markup
  if(!modal.open)modal.showModal()
}
function close(){modal.close()}
const foot='<footer><button id="back">Close</button></footer>'
let generation=0,dirty=false
async function flush(label=''){
  if(blocked)throw Error('Open a copy to recover this edit.')
  clearTimeout(saving)
  const token=++generation
  $('saveStatus').textContent='Saving…'
  try{
    const row=await save(p,{label,frame:f,selected:id})
    if(token===generation){
      dirty=false
      $('saveStatus').textContent='Saved locally'
      $('revision').textContent='v'+row.n
    }
    return row
  }catch(e){
    if(token===generation)$('saveStatus').textContent='Unsaved · check storage'
    throw e
  }
}
function persist(){
  if(blocked)return
  clearTimeout(saving)
  generation++;dirty=true
  $('saveStatus').textContent='Saving…'
  saving=setTimeout(()=>flush().catch(e=>notify(e.message)),350)
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&dirty)flush().catch(e=>notify(e.message))
})
function activate(next,position={}){
  pause();clearTimeout(saving);generation++;blocked=false
  p=next;identify(p)
  f=position.frame||0;id=position.selected||all(p).find(c=>c.kind!=='text')?.id
  undo.length=redo.length=0
  $('zoom').value=1;close();hidePanels()
  pages.set('edit');refresh();persist()
  if(p.interview&&!media.has(p.shortSource.src))interviewPanel(api)
}
function newProject(action){
  const next=action==='gear'?designLesson():project(action==='demo')
  clearMedia();activate(next)
}
async function duplicateProject(){
  const next=copyProject(p)
  await save(next,{label:'First copy',frame:f,selected:id})
  activate(next,{frame:f,selected:id})
  notify('Opened an independent copy.')
}
async function openProject(projectId,rev){
  const position={}
  const saved=await restore(projectId,rev,position)
  if(!saved)throw Error('Could not decode this project.')
  activate(saved,position)
  if(rev)notify('Version restored. Your later edits are still in history.')
}
function home(){
  projectPanel(api,{flush,open:openProject,duplicate:duplicateProject,create:async()=>{await flush();newProject('blank')}})
}
$('projects').onclick=$('manageProjects').onclick=home
document.querySelector('header a').onclick=e=>{e.preventDefault();home()}
function state(){identify(p);return {p:structuredClone(p),id,f}}
function snapshot(){
  undo.push(state());if(undo.length>60)undo.shift()
  redo.length=0;buttons()
}
function commit(fn){
  pause();snapshot();fn();refresh();persist()
}
function history(from,to){
  if(!from.length)return
  pause();to.push(state())
  ;({p,id,f}=from.pop())
  refresh();persist()
}
function buttons(){
  $('undo').disabled=!undo.length;$('redo').disabled=!redo.length
  const c=api.selected
  $('delete').disabled=$('duplicate').disabled=$('group').disabled=$('rippleDelete').disabled=!c
  $('split').disabled=!c||f<=c.start||f>=end(c)
  $('export').disabled=!all(p).length
}
function update(){
  const v=++version
  f=clamp(f,0,duration(p)-1)
  $('clock').textContent=frameText(f)
  $('total').textContent=frameText(duration(p))
  needle(api);if(pages.name!=='audio')sync(api);buttons()
  prepare(p,f,playing).then(()=>{if(v===version){draw(ctx,p,f,{bypassColor:pages.bypassColor});pages.paint(screen,playing);$('renderer').textContent=gpuStatus()}}).catch(e=>{
    if(v===version){pause();notify(e.message)}
  })
}
function refresh(){
  $('name').value=p.name
  $('ratio').value=p.tall?'tall':'wide'
  $('stage').classList.toggle('tall',p.tall)
  paintGuides()
  if(screen.width!==(p.tall?540:960)){
    screen.width=p.tall?540:960;screen.height=p.tall?960:540
  }
  f=clamp(f,0,duration(p)-1)
  if(!api.selected)id=all(p).find(c=>active(c,f))?.id
  const gaps=all(p).filter(c=>c.sync&&(c.sync.issue??(c.sync.missing+Math.max(0,c.sync.tail)>.08)))
  const warning=$('audioWarning')
  warning.hidden=!gaps.length
  if(gaps.length){
    const c=gaps[0]
    const problem={2:'Audio overlap',3:'Audio limit',4:'Late audio start'}[c.sync.issue]
    warning.textContent=(problem||'Audio gap · '+(c.sync.missingSeconds??c.sync.missing+Math.max(0,c.sync.tail)).toFixed(2)+' s')+' · Review'
    warning.onclick=()=>{
      pause();pages.set('edit');select(c.id);$('inspector').hidden=false
      $('properties').scrollTop=$('properties').scrollHeight
    }
  }
  library();timeline(api);renderInspector();pages.refresh();update()
}
function seek(frame){
  pause();f=clamp(Math.round(frame),0,duration(p)-1);update()
}
function select(key){
  if(!clip(p,key))return
  id=key
  if(!active(api.selected,f))f=api.selected.start
  for(const el of document.querySelectorAll('.clip'))el.classList.toggle('selected',el.dataset.id===id||!!api.selected.group&&el.dataset.group===api.selected.group)
  renderInspector();pages.refresh();update()
}
function pause(){
  if(loadingSound){
    loadingSound.abort();loadingSound=null
    $('play').innerHTML=icon('play');$('play').title='Play (Space)'
    $('play').setAttribute('aria-label',$('play').title)
  }
  if(!playing)return
  playing=false;cancelAnimationFrame(request);stopSound()
  $('play').innerHTML=icon('play')
  $('play').title='Play (Space)';$('play').setAttribute('aria-label',$('play').title)
}
let loadingSound=false
async function play(){
  if(playing||loadingSound){pause();update();return}
  if(p.interview){
    const active=p
    const controller=loadingSound=new AbortController()
    $('play').innerHTML=icon('x');$('play').title='Cancel audio preparation'
    $('play').setAttribute('aria-label',$('play').title)
    try{
      const {draftAudio}=await import('./interview-batch.js')
      await draftAudio(active,{preview:true,signal:controller.signal,progress:m=>{if(!controller.signal.aborted)notify(m)}})
      if(p!==active||modal.open||controller.signal.aborted)return
      timeline(api)
    }catch(e){if(!controller.signal.aborted)notify(e.message);return}
    finally{if(loadingSound===controller)pause()}
  }
  if(f===duration(p)-1)f=0
  playing=true;initial=f;origin=performance.now()
  $('play').innerHTML=icon('pause');$('play').title='Pause (Space)'
  $('play').setAttribute('aria-label',$('play').title)
  try{startSound(p,f)}catch(e){pause();notify(e.message);return}
  update()
  function tick(){
    if(!playing)return
    const next=playbackFrame(initial,origin)
    if(next>=duration(p)){
      pause();f=loop?0:duration(p)-1;update()
      if(loop)play()
      return
    }
    if(next!==f){f=next;update()}
    request=requestAnimationFrame(tick)
  }
  request=requestAnimationFrame(tick)
}
function layer(i){
  const t=p.tracks[i]
  title('Edit track','<label class="row">Name<input id="laneName" maxlength="32" value="'+esc(t.name)+'"></label><div class="row"><button class="outline" id="raise">Move up</button><button class="outline" id="lower">Move down</button><button class="outline" id="remove">Remove</button></div><p>Tracks at the top appear in front. Removing a track also removes its clips. Use Undo to restore them.</p><footer><button id="back">Cancel</button><button id="rename" class="primary">Rename</button></footer>')
  $('raise').disabled=i===0;$('lower').disabled=i===p.tracks.length-1
  $('remove').disabled=p.tracks.length===1
  $('back').onclick=close
  const edit=fn=>{commit(fn);close()}
  $('rename').onclick=()=>edit(()=>t.name=$('laneName').value.trim()||t.name)
  $('remove').onclick=()=>edit(()=>p.tracks.splice(i,1))
  $('raise').onclick=()=>edit(()=>p.tracks.splice(i-1,2,t,p.tracks[i-1]))
  $('lower').onclick=()=>edit(()=>p.tracks.splice(i,2,p.tracks[i+1],t))
}
function newLane(type,name){
  const t=lane(name,type)
  const i=type==='picture'?p.tracks.findIndex(l=>l.type!=='text'):type==='audio'?p.tracks.length:0
  p.tracks.splice(i===-1?p.tracks.length:i,0,t)
  return t
}
function put(c,name){
  const type=c.kind==='audio'?'audio':c.kind==='text'?'text':'picture'
  if(c.start>=108000||c.len<1)throw Error('One hour timeline limit reached.')
  c.len=Math.min(c.len,108000-c.start)
  const usable=t=>t.type===type&&!t.hidden&&fit(t,c)
  const t=(name?p.tracks.find(t=>usable(t)&&t.name===name):
    (api.lane&&usable(api.lane)?api.lane:p.tracks.find(usable)))||newLane(type,name||({text:'Captions',picture:'Video',audio:'Audio'})[type])
  insert(p,c,t.id);id=c.id
}
function addAsset(a){
  const props=a.kind==='model'?{...modelDefaults}:['image'].includes(a.kind)?{}:{max:a.len}
  const base=type=>!p.tracks.some(t=>t.type===type&&t.clips.length)
  const lane=base('picture')&&a.kind!=='audio'&&p.tracks.some(t=>t.type==='picture'&&t.name==='Picture'&&!t.hidden)?'Picture':null
  put(make(a.kind,a.name,f,a.len,{src:a.id,...props}),lane)
}
function recentInterview(source,status){
  const b=$('recentInterview')
  b.hidden=false
  b.querySelector('strong').textContent=source.name
  b.querySelector('small').textContent=status||frameText(source.len).slice(0,-3)+' · Open saved index'
  b.title='Resume or relink '+source.name
  b.onclick=()=>interviewPanel(api,undefined,undefined,source.digest)
}
async function findRecentInterview(){
  // Only load source metadata here. Checkpoint verification runs on open.
  const saved=await interviewRecords('sources')
  const latest=saved.filter(s=>s.lastOpened).sort((a,b)=>b.lastOpened-a.lastOpened)[0]
  const source=latest||saved.find(s=>s.digest===p.interview?.digest)||saved.at(-1)
  if(source&&$('recentInterview').hidden)recentInterview(source)
}
function library(){
  $('count').textContent=media.size+offline.size
  const list=$('assets')
  list.replaceChildren()
  if(!media.size&&!offline.size)list.innerHTML='<small>Imported files and recordings appear here.</small>'
  for(const a of offline.values()){
    const b=document.createElement('button')
    b.className='asset';b.innerHTML=icon('link')+'<span>'+esc(a.name)+'<small>Relink original</small></span>'
    b.onclick=()=>{
      pause()
      const input=document.createElement('input')
      input.type='file'
      input.onchange=async()=>{
        if(!input.files.length||modal.open)return
        title('Verifying original','<progress></progress>')
        modal.oncancel=e=>e.preventDefault()
        try{
          const asset=await relinkLocal(a.id,input.files[0])
          if(asset.interviewDigest)api.relinkInterview(asset,asset.interviewDigest)
          refresh();persist();notify('Original verified and linked.')
        }catch(e){notify(e.message)}
        finally{modal.oncancel=null;close()}
      }
      input.click()
    }
    list.append(b)
  }
  for(const a of media.values()){
    const b=document.createElement('button')
    b.className='asset';b.title=a.rangeAudio?'Open interview · '+a.name:'Add '+a.name+' at playhead'
    const detail=a.rangeAudio?'Interview · '+frameText(a.len).slice(0,-3):a.mesh?.format==='step'?'STEP · '+a.mesh.parts.length+' parts':a.kind+' · '+(a.len/FPS).toFixed(1)+' s'
    b.innerHTML=`<span>${esc(a.name)}<small>${detail}</small></span>`
    b.prepend(thumb(a))
    b.onclick=()=>{
      if(a.rangeAudio)return interviewPanel(api,a)
      commit(()=>addAsset(a));dismiss()
    }
    list.append(b)
  }
}
function scriptWindow(){
  const total=duration(p)
  if(total>FPS){
    const remain=total-f
    if(remain>FPS)return {start:f,span:remain/FPS}
    return {start:0,span:total/FPS}
  }
  return {start:f,span:0}
}
function captionFile(file){return /\.(srt|txt)$/i.test(file.name)}
async function readCaptions(file){
  if(file.size>1000000)throw Error(/\.txt$/i.test(file.name)?'Script exceeds 1 MB.':'SRT exceeds 1 MB.')
  const text=await file.text()
  return /\.txt$/i.test(file.name)?parseScript(text,scriptWindow()):parseSRT(text)
}
function placeCaptions(cues,name){
  const empty=p.tracks.find(t=>t.type==='text'&&t.name===name&&!t.clips.length&&!t.hidden)
  const t=empty||newLane('text',name)
  t.clips=cues;id=t.clips[0]?.id
}
async function importOne(file,{force}={}){
  if(modal.open&&!force)throw Error('Close the open dialog before importing.')
  if(captionFile(file)){
    const cues=await readCaptions(file)
    const kind=/\.txt$/i.test(file.name)?'txt':'srt'
    commit(()=>placeCaptions(cues,kind==='txt'?'Captions':'Subtitles'))
    return {name:file.name,kind,mediaId:null,clipId:cues[0]?.id||null,clipIds:cues.map(c=>c.id),duration:cues.length?end(cues.at(-1))/FPS:0}
  }
  const a=await ingest(file)
  if(a.rangeAudio)throw Error('This recording is longer than the timeline. Open it in Interviews.')
  let clipId
  commit(()=>{
    const before=f
    addAsset(a)
    clipId=id
    f=before
  })
  const warning=silentVideoNote(a,file.name)
  return {name:a.name,kind:a.kind,mediaId:a.id,clipId,clipIds:[clipId],duration:a.len/FPS,parts:a.mesh?.parts?.map(p=>p.name)||[],warning}
}
function applySrt(text){
  const cues=parseSRT(text)
  commit(()=>{
    const t=newLane('text','Subtitles')
    t.clips=cues;id=t.clips[0]?.id
  })
  return cues
}
function offerAfterImport(imported,resolved,opts={}){
  const captions=resolved?.captions||[]
  const auto=opts.transcribe??autoTranscribe()
  if(captions.length&&opts.captions!==false){
    title('Captions available',captionOfferMarkup(captions))
    $('useCaptions').onclick=()=>{
      try{applySrt(captions[0].srt);close();notify('Added the platform captions as an SRT track.')}
      catch(e){notify(e.message)}
    }
    $('transcribeInstead').onclick=()=>{close();transcribePanel(api)}
    $('skipCaptions').onclick=close
    return
  }
  if(auto){
    transcribePanel(api)
    return
  }
  if(opts.offerTranscribe===false)return
  title('Imported',transcribeOfferMarkup())
  $('transcribeNow').onclick=()=>{close();transcribePanel(api)}
  $('skipTranscribe').onclick=close
}
async function importFromUrl(url,opts={}){
  const progress=(info)=>{
    const bar=$('importBar'),status=$('importStatus')
    if(bar){
      bar.hidden=false
      if(info.total){bar.max=info.total;bar.value=info.loaded}
      else bar.removeAttribute('value')
    }
    if(status)status.textContent=info.total?
      'Downloading '+Math.round(info.loaded/1048576)+' / '+Math.round(info.total/1048576)+' MiB':
      'Downloading '+Math.round(info.loaded/1048576)+' MiB'
    opts.onProgress?.(info)
  }
  const resolved=await resolveImport(url,{relay:opts.relayUrl,signal:opts.signal,onProgress:progress})
  progress({loaded:resolved.blob.size,total:resolved.blob.size,ratio:1})
  const type=resolved.blob.type||(/\.(mp3|wav|m4a|aac|ogg)$/i.test(resolved.filename)?'audio/mpeg':'video/mp4')
  const file=new File([resolved.blob],resolved.filename||'download.mp4',{type})
  if(modal.open)close()
  const imported=await importOne(file,{force:true})
  if(opts.captions!==false&&resolved.captions?.length&&opts.applyCaptions){
    applySrt(resolved.captions[0].srt)
  }
  return {...imported,source:resolved.parsed.kind,captions:resolved.captions||[],via:resolved.via,filename:file.name}
}
function openImportPanel(message=''){
  title('Import files',importPanelMarkup({relay:relayUrl(),auto:autoTranscribe()}))
  const urlField=$('importUrl'),relayField=$('relayUrl'),error=$('importError')
  const rights=$('youtubeRights')
  error.textContent=message
  const syncRights=()=>{
    const kind=classifyUrl(urlField.value).kind
    rights.hidden=kind!=='youtube'
  }
  urlField.oninput=syncRights
  $('relayUrl').onchange=()=>setRelayUrl(relayField.value)
  $('autoTranscribe').onchange=e=>setAutoTranscribe(e.target.checked)
  $('chooseFiles').onclick=()=>{close();$('files').click()}
  $('back').onclick=close
  $('startUrlImport').onclick=async()=>{
    setRelayUrl(relayField.value)
    setAutoTranscribe($('autoTranscribe').checked)
    error.textContent=''
    $('importProgress').hidden=false
    $('startUrlImport').disabled=true
    const auto=$('autoTranscribe').checked
    try{
      const imported=await importFromUrl(urlField.value,{
        transcribe:auto,
        onProgress:info=>{
          const bar=$('importBar'),status=$('importStatus')
          if(!bar)return
          if(info.total){bar.max=info.total;bar.value=info.loaded}
          if(status)status.textContent=info.total?
            'Downloading '+Math.round(info.loaded/1e6)+' / '+Math.round(info.total/1e6)+' MB':
            'Downloading…'
        }
      })
      offerAfterImport(imported,{captions:imported.captions},{transcribe:auto})
    }catch(e){
      if(!$('importError'))openImportPanel(e.message)
      else{
        $('importError').textContent=e.message
        $('startUrlImport').disabled=false
      }
    }
  }
  urlField.focus()
}
async function importFiles(files){
  if(!files.length||modal.open)return
  title('Reading local files','<progress></progress><p id="importStatus" role="status"></p>')
  modal.oncancel=e=>e.preventDefault()
  const items=[],long=[],captions=[],errors=[],notes=[],libraries=[]
  for(const file of files.filter(file=>/\.mtl$/i.test(file.name))){
    if(file.size>1048576)errors.push(file.name+' — MTL exceeds 1 MB.')
    else libraries.push({name:file.name,text:await file.text()})
  }
  const objects=files.some(file=>/\.obj$/i.test(file.name))
  for(const file of files){
    try{
      if(captionFile(file)){captions.push(file);continue}
      if(/\.mtl$/i.test(file.name))continue
      const a=await ingest(file,file.name,0,undefined,undefined,libraries,(message,share)=>{
        const bar=modal.querySelector('progress'),line=$('importStatus')
        if(!bar||!line)return
        line.textContent=file.name+' · '+message
        if(share===undefined)bar.removeAttribute('value');else bar.value=share
      })
      if(a.rangeAudio){long.push(a);continue}
      items.push(a)
      const silent=silentVideoNote(a,file.name)
      if(silent)notes.push(silent)
      if(a.missingMTL)errors.push(file.name+' uses '+a.missingMTL+'. Import both files together for its original colors. It shows in the accent color for now.')
    }catch(e){errors.push(file.name+' — '+e.message)}
  }
  // A material file dropped after its OBJ recolors the model in place.
  if(!objects)for(const library of libraries){
    const owners=[...media.values()].filter(a=>wantsLibrary(a,library.name))
    for(const a of owners){
      try{await ingest(a.blob,a.name,a.hint,a.id,a.kind,[library])}
      catch(e){errors.push(library.name+' — '+e.message)}
    }
    if(owners.length){refresh();persist()}
    else errors.push(library.name+' — Import it together with its OBJ file.')
  }
  // The interview importer validates SRT times against the full source.
  // The one-hour timeline parser would reject cues past minute 60.
  let supplied
  const srtFiles=captions.filter(file=>/\.srt$/i.test(file.name))
  if(long.length){
    if(long.length===1&&srtFiles.length===1&&captions.length===1&&!items.some(a=>a.kind==='video'))supplied=srtFiles[0]
    else if(captions.length)errors.push('Multiple sources or subtitle files. Use Load SRT in each interview to select its subtitles.')
    if(long.length>1)errors.push('Opening the first interview. Select another recording from the interview list.')
  }else for(const file of captions){
    try{
      items.push({cues:await readCaptions(file),script:/\.txt$/i.test(file.name)})
    }catch(e){errors.push(file.name+' — '+e.message)}
  }
  modal.oncancel=null
  if(notes.length)notify(notes.join(' '))
  if(items.length)commit(()=>{
    const before=f
    for(const a of items){
      if(a.cues){
        placeCaptions(a.cues,a.script?'Captions':'Subtitles')
      }else{
        if(f>=108000)f=before
        addAsset(a)
        f=end(api.selected)
      }
    }
    f=before
    if(items.length>1)id=all(p).find(c=>active(c,f)&&items.some(a=>a.id===c.src))?.id||id
  })
  dismiss()
  const finish=()=>long.length?interviewPanel(api,long[0],supplied):close()
  if(errors.length){
    title('Import notes',errors.map(s=>'<p>'+esc(s)+'</p>').join('')+foot)
    if(long.length)$('back').textContent='Open interview'
    $('back').onclick=finish
  }else finish()
}
function saveAs(blob,ext){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=(p.name||'Take One')+ext;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function fileMenu(){
  title('Project',`<div class="menu"><button id="projectFiles">Projects &amp; version history</button><button id="newDraft">Create with AI · New storyboard</button><button id="newShort">Make shorts</button><button id="openInterview">Interview index &amp; batch export</button><button id="fileMotion">Motion graphics</button>${p.previous?'<button id="restoreDraft">Restore previous edit</button>':''}<button id="blank">New project</button><button id="demo">Load slider–crank example</button><button id="gear">Load 60 s gear example</button>
    <button id="voiceover">Record voice-over</button><button id="fileTTS">Generate voice-over</button><button id="fileCC">Transcribe to captions</button><button id="srt">Download subtitles (.srt)</button>
    <button id="still">Save preview frame (.png)</button><button id="benchmark">Run 1080p benchmark</button></div>
    <p>Projects and versions are local to this browser. Keep your original files.</p>${foot}`)
  $('back').onclick=close
  $('projectFiles').onclick=home
  $('newDraft').onclick=()=>openDirector(api)
  $('newShort').onclick=()=>shortPanel(api)
  $('openInterview').onclick=()=>interviewPanel(api)
  $('fileMotion').onclick=()=>motionPanel(api)
  if(p.previous)$('restoreDraft').onclick=()=>{
    commit(()=>{p=p.previous;f=0;id=null});close()
  }
  for(const action of ['blank','demo','gear'])$(action).onclick=()=>{
    title('Open a new project?','<p>Your current edit stays in Local projects. The new project starts with an empty media pool.</p><footer><button id="back">Cancel</button><button id="replace" class="primary">Continue</button></footer>')
    $('back').onclick=close
    const next=$('replace')
    next.disabled=true
    next.onclick=()=>newProject(action)
    const ready=blocked?Promise.resolve():flush()
    ready.then(()=>next.disabled=false).catch(e=>{
      if(next.isConnected)modal.querySelector('p').textContent=e.message
    })
  }
  $('srt').disabled=!subtitles(p)
  $('srt').onclick=()=>{saveAs(new Blob([subtitles(p)],{type:'text/plain'}),'.srt');close()}
  $('benchmark').onclick=()=>exportPanel(api,true)
  $('still').onclick=()=>{screen.toBlob(b=>saveAs(b,'.png'));close()}
  $('fileCC').onclick=()=>transcribePanel(api)
  $('fileTTS').onclick=()=>ttsPanel(api)
  $('voiceover').onclick=()=>recordPanel(api,true)
}
function dismiss(){
  if(narrow.matches)$('inspector').hidden=$('library').hidden=true
}
function hidePanels(){$('inspector').hidden=$('library').hidden=narrow.matches}
hidePanels();narrow.onchange=hidePanels
$('closeBin').onclick=()=>$('library').hidden=true
$('closeIns').onclick=()=>$('inspector').hidden=true
$('toggleIns').onclick=()=>{if(narrow.matches)$('library').hidden=true;$('inspector').hidden=!$('inspector').hidden}
$('toggleBin').onclick=()=>{if(narrow.matches)$('inspector').hidden=true;$('library').hidden=!$('library').hidden}
$('file').onclick=fileMenu
$('interviewsButton').onclick=()=>interviewPanel(api)
$('shorts').onclick=()=>shortPanel(api)
$('graphics').onclick=()=>motionPanel(api)
$('tts').onclick=()=>ttsPanel(api)
$('createAI').onclick=()=>openDirector(api)
$('name').onchange=()=>commit(()=>p.name=$('name').value.trim()||'Untitled edit')
$('undo').onclick=()=>history(undo,redo)
$('redo').onclick=()=>history(redo,undo)
$('play').onclick=play
$('first').onclick=()=>seek(0)
$('next').onclick=()=>seek(f+1)
$('prev').onclick=()=>seek(f-1)
function clipMesh(c){
  try{
    if(c?.design)return meshFor(c.design)
    return media.get(c?.src)?.mesh||null
  }catch{return media.get(c?.src)?.mesh||null}
}
function paintGuides(){
  const on=$('guides').getAttribute('aria-pressed')==='true'
  $('safe').hidden=!on
  const platform=on&&p.tall&&$('platformGuides').getAttribute('aria-pressed')==='true'
  $('platformGuides').hidden=!p.tall
  for(const el of $('safe').querySelectorAll('.platform'))el.hidden=!platform
  $('safe').querySelector('.platformKey').hidden=!platform
}
$('ratio').onchange=()=>{
  let adapted=false
  commit(()=>{
    const tall=$('ratio').value==='tall', from=p.tall, first=!hasSavedView(p,tall)
    changeView(p,tall)
    if(first){adaptAspect(p,from,clipMesh);adapted=true}
  })
  paintGuides()
  if(adapted)notify('Fitted 3D clips and moved titles into the safe area. Undo restores the previous layout.')
}
$('guides').onclick=()=>{
  $('guides').setAttribute('aria-pressed',String($('guides').getAttribute('aria-pressed')!=='true'))
  paintGuides()
}
$('platformGuides').onclick=()=>{
  const next=$('platformGuides').getAttribute('aria-pressed')!=='true'
  $('platformGuides').setAttribute('aria-pressed',String(next))
  if(next&&$('guides').getAttribute('aria-pressed')!=='true')$('guides').click()
  else paintGuides()
}
$('loop').onclick=()=>$('loop').setAttribute('aria-pressed',String(loop=!loop))
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $('monitor').requestFullscreen()}
  catch{notify('Full screen is unavailable here.')}
}
$('drop').onclick=$('import').onclick=$('pasteLink').onclick=()=>openImportPanel()
$('files').onchange=()=>{importFiles([...$('files').files]);$('files').value=''}
document.ondragover=e=>{e.preventDefault();if(!modal.open)document.body.classList.add('over')}
document.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('over')}
document.ondrop=e=>{e.preventDefault();document.body.classList.remove('over');importFiles([...e.dataTransfer.files])}
$('text').onclick=()=>{if(pages.name==='audio')pages.set('edit');commit(()=>put(make('text','Your caption',f,90,{size:52,y:35,highlight:'caption',color:'#ff594d'})));dismiss();$('inspector').hidden=false;document.querySelector('textarea').select()}
$('design').onclick=()=>designPanel(api)
$('lesson').onclick=()=>{fileMenu();$('gear').click()}
$('transcribe').onclick=()=>transcribePanel(api)
$('model').onclick=()=>{commit(()=>put(make('model','Slider–crank',f,180,{...modelDefaults})));dismiss()}
$('split').onclick=()=>{if(!api.selected||!active(api.selected,f)||api.selected.start===f)return;commit(()=>id=split(p,id,f))}
$('group').onclick=()=>groupPanel(api)
for(const button of ['delete','rippleDelete'])$(button).onclick=()=>{
  if(api.selected)commit(()=>{deleteSelection(p,id,button==='rippleDelete');id=null;delete p.editRange})
}
$('duplicate').onclick=()=>{
  if(!api.selected)return
  const apply=duplicateSelection(p,id)
  if(!apply){notify('Make room after the selection first.');return}
  commit(()=>{id=apply();f=api.selected.start})
}
$('addTrack').onclick=()=>{
  title('Add a track','<div class="menu"><button id="picture">Video or image</button><button id="captions">Captions</button><button id="audio">Audio</button></div>'+foot)
  for(const [key,type,label] of [['picture','picture','Video'],['captions','text','Captions'],['audio','audio','Audio']])$(key).onclick=()=>{
    commit(()=>newLane(type,label+' '+(p.tracks.filter(t=>t.type===type).length+1)));close()
  }
  $('back').onclick=close
}
$('record').onclick=()=>recordPanel(api)
$('assist').onclick=()=>autoPanel(api)
$('export').onclick=()=>exportPanel(api)
screen.onpointerdown=e=>{
  pause();dismiss()
  const c=api.selected
  if(!c||!active(c,f)||c.kind==='audio')return
  const q={...evaluated(c,f)},rect=screen.getBoundingClientRect()
  let moved=false
  drag(e,ev=>{
    if(!moved)snapshot()
    moved=true
    const pos={x:clamp(q.x+(ev.clientX-e.clientX)*100/rect.width,-100,100),y:clamp(q.y+(ev.clientY-e.clientY)*100/rect.height,-100,100)}
    if(c.keys.length)keyframe(c,f,pos);else Object.assign(c,pos)
    update()
  },()=>{if(moved){timeline(api);persist()}})
}
document.onkeydown=e=>{
  if(modal.open||e.target.matches('input,textarea,select,[contenteditable]'))return
  const key=e.key.toLowerCase()
  if(key==='escape'&&narrow.matches){dismiss();return}
  if(e.altKey||e.isComposing)return
  if(key===' '&&e.target.matches('button:focus-visible')&&e.target.id!=='play')return
  if(!e.ctrlKey&&!e.metaKey&&['i','o'].includes(key)){
    e.preventDefault();if(pages.name!=='cut')pages.set('cut')
    $(key==='i'?'markIn':'markOut').click();return
  }
  if(e.shiftKey&&['delete','backspace','l'].includes(key)){
    e.preventDefault();$(key==='l'?'group':'rippleDelete').click();return
  }
  const action=e.metaKey||e.ctrlKey?({z:e.shiftKey?'redo':'undo',y:'redo',d:'duplicate',s:'projects'})[key]:
    ({' ':'play',s:'split',delete:'delete',backspace:'delete',arrowleft:'prev',arrowright:'next',home:'first',g:'guides',escape:'closeIns'})[key]
  if(action){e.preventDefault();$(action).click()}
}
async function init(){
  document.body.inert=true
  const query=new URLSearchParams(location.search)
  const [ready]=await Promise.allSettled([enableDesign(),initializeGPU(),openMotion()])
  if(ready.status==='rejected')notify(ready.reason.message)
  if(query.get('interview')==='1'||query.get('shorts')==='1'||query.get('create')==='1'||query.get('record')==='1'||(query.get('design')==='1'&&ready.status==='fulfilled')){
    p=project(false);id=undefined
  }else if(query.get('lesson')==='gear'&&ready.status==='fulfilled'){
    p=designLesson();id=all(p).find(c=>c.kind==='model').id
  }
  try{
    const position={}
    const saved=await restore(undefined,undefined,position)
    if(saved){p=saved;$('revision').textContent=position.n?'v'+position.n:'';f=position.frame||0;id=position.selected||all(p).find(c=>c.kind==='model')?.id||all(p)[0]?.id;$('saveStatus').textContent='Saved locally'}
  }catch(e){blocked=true;$('saveStatus').textContent='Autosave off';notify('Could not restore this session. Start a new project to reset storage.')}
  if(!$('saveStatus').textContent){
    const options=new URLSearchParams(location.search)
    f=clamp(parseInt(options.get('frame'))||0,0,duration(p)-1)
    if(options.get('lesson')==='gear')id=all(p).find(c=>c.kind==='model'&&active(c,f))?.id||id
    p.tall=options.get('vertical')==='1'
    if(options.get('guides')==='1')$('guides').click()
    if(options.get('platform')==='1')$('platformGuides').click()
    if(options.get('library')==='0'&&p.tracks[0]){
      $('library').hidden=true
      id=p.tracks[0].clips.find(c=>active(c,f))?.id||id
    }
  }
  const thumb=document.createElement('canvas')
  thumb.width=112;thumb.height=64
  renderModel(thumb.getContext('2d'),112,64,0,modelDefaults)
  $('thumb').replaceChildren(thumb)
  identify(p)
  wireTimeline(api);refresh()
  if(offline.size&&!p.interview)notify('Choose Media and relink the original recording to continue.')
  $('divider').onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault()
    document.documentElement.style.setProperty('--timeline',clamp($('timeline').clientHeight+(e.key==='ArrowUp'?20:-20),125,Math.max(125,innerHeight-270))+'px')
  }
  $('arrange').addEventListener('click',e=>{
    const el=e.target.closest('.clip')
    if(el&&e.detail===0){pause();select(el.dataset.id)}
  })
  findRecentInterview().catch(()=>{}) // A blocked index must not disable the editor.
  automation.bind({
    get project(){return p},
    get frame(){return f},
    get blocked(){return blocked},
    modalOpen:()=>modal.open,
    commit,put,select,seek,pause,activate,importOne,importFromUrl,applySrt,offerAfterImport,
    transcribe:()=>transcribePanel(api),
    download:(blob,ext)=>saveAs(blob,ext)
  })
  document.body.inert=false;document.body.dataset.ready='true'
  if(query.get('interview')==='1'||(p.interview&&!media.has(p.shortSource.src)))interviewPanel(api)
  else if(query.get('shorts')==='1')shortPanel(api)
  else if(query.get('create')==='1')openDirector(api)
  else if(query.get('record')==='1')recordPanel(api)
  else if(query.get('benchmark')==='1'&&ready.status==='fulfilled')exportPanel(api,true)
  else if(query.get('design')==='1')designPanel(api)
  else if(query.get('lesson')==='gear'&&$('saveStatus').textContent==='Saved locally')
    notify('Your saved edit is open. Choose File → Load 60 s gear example to replace it.')
}
init().catch(e=>{document.body.inert=false;notify(e.message);console.error(e);automation.fail(e)})
