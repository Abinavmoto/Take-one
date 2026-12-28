import {changeView,list as interviewRecords} from './interview-store.js'
import {openMotion,motionPanel} from './motion.js'
import {interviewPanel} from './interview.js'
import {shortPanel} from './shorts.js'
import {lane,project,fit,insert,split,make,modelDefaults,active,evaluated,clamp,uid,frameText,FPS,duration,end,clip,track,keyframe,parseSRT,subtitles,all} from './edit.js'
import {media,save,restore,prepare,draw,clearMedia,ingest,stopSound,startSound} from './media.js'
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
import {recordPanel,autoPanel} from './record-panel.js'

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
  applyDraft(next){
    const current={...p};delete current.previous
    commit(()=>{
      p={...next,previous:current};f=0
      id=all(p).find(c=>c.kind!=='text')?.id
      $('zoom').value=1
    })
    close();hidePanels()
    notify('Draft ready. Undo or use File → Restore previous edit to go back.')
  },record:voice=>recordPanel(api,voice),
  commit,snapshot,put,select,seek,pause,modal,title,close,notify,refresh,esc,layer,recentInterview,
  editDesign:()=>designPanel(api,true),timeline:()=>timeline(api),redraw:()=>{update();persist()}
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
function persist(){
  if(blocked)return
  clearTimeout(saving)
  $('saveStatus').textContent='Saving…'
  saving=setTimeout(async()=>{
    try{await save(p);$('saveStatus').textContent='Saved locally'}
    catch{$('saveStatus').textContent='Unsaved · check browser storage'}
  },350)
}
function state(){return {p:structuredClone(p),id,f}}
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
  $('delete').disabled=$('duplicate').disabled=!c
  $('split').disabled=!c||f<=c.start||f>=end(c)
  $('export').disabled=!all(p).length
}
function update(){
  const v=++version
  f=clamp(f,0,duration(p)-1)
  $('clock').textContent=frameText(f)
  $('total').textContent=frameText(duration(p))
  needle(api);sync(api);buttons()
  prepare(p,f,playing).then(()=>{if(v===version){draw(ctx,p,f);$('renderer').textContent=gpuStatus()}}).catch(e=>{
    if(v===version){pause();notify(e.message)}
  })
}
function refresh(){
  $('name').value=p.name
  $('ratio').value=p.tall?'tall':'wide'
  $('stage').classList.toggle('tall',p.tall)
  if(screen.width!==(p.tall?540:960)){
    screen.width=p.tall?540:960;screen.height=p.tall?960:540
  }
  f=clamp(f,0,duration(p)-1)
  if(!api.selected)id=all(p).find(c=>active(c,f))?.id
  library();timeline(api);inspect(api);update()
}
function seek(frame){
  pause();f=clamp(Math.round(frame),0,duration(p)-1);update()
}
function select(key){
  id=key
  if(!active(api.selected,f))f=api.selected.start
  for(const el of document.querySelectorAll('.clip'))el.classList.toggle('selected',el.dataset.id===id)
  inspect(api);update()
}
function pause(){
  if(!playing)return
  playing=false;cancelAnimationFrame(request);stopSound()
  $('play').innerHTML=icon('play')
  $('play').title='Play (Space)'
}
let loadingSound=false
async function play(){
  if(playing){pause();update();return}
  if(loadingSound)return
  if(p.interview){
    const active=p
    loadingSound=true
    try{
      const {draftAudio}=await import('./interview-batch.js')
      await draftAudio(active,{preview:true,progress:notify})
      if(p!==active||modal.open)return
    }catch(e){notify(e.message);return}finally{loadingSound=false}
  }
  if(f===duration(p)-1)f=0
  playing=true;initial=f;origin=performance.now()
  $('play').innerHTML=icon('pause');$('play').title='Pause (Space)'
  startSound(p,f);update()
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
  put(make(a.kind,a.name,f,a.len,{src:a.id,...props}))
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
  $('count').textContent=media.size
  const list=$('assets')
  list.replaceChildren()
  if(!media.size)list.innerHTML='<small>Imported files and recordings appear here.</small>'
  for(const a of media.values()){
    const b=document.createElement('button')
    b.className='asset';b.title=a.rangeAudio?'Open interview · '+a.name:'Add '+a.name+' at playhead'
    const detail=a.rangeAudio?'Interview · '+frameText(a.len).slice(0,-3):a.kind+' · '+(a.len/FPS).toFixed(1)+' s'
    b.innerHTML=`<span>${esc(a.name)}<small>${detail}</small></span>`
    b.prepend(thumb(a))
    b.onclick=()=>{
      if(a.rangeAudio)return interviewPanel(api,a)
      commit(()=>addAsset(a));dismiss()
    }
    list.append(b)
  }
}
async function importFiles(files){
  if(!files.length||modal.open)return
  title('Reading local files','<progress></progress>')
  modal.oncancel=e=>e.preventDefault()
  const items=[],long=[],captions=[],errors=[]
  for(const file of files){
    try{
      if(/\.srt$/i.test(file.name)){captions.push(file);continue}
      const a=await ingest(file)
      if(a.rangeAudio){long.push(a);continue}
      items.push(a)
      if(a.kind==='video'&&!a.audio)errors.push(file.name+' has no decodable audio. Add a separate WAV track if needed.')
    }catch(e){errors.push(file.name+' — '+e.message)}
  }
  // The interview importer validates SRT times against the full source.
  // The one-hour timeline parser would reject cues past minute 60.
  let supplied
  if(long.length){
    if(long.length===1&&captions.length===1&&!items.some(a=>a.kind==='video'))supplied=captions[0]
    else if(captions.length)errors.push('Multiple sources or subtitle files. Use Load SRT in each interview to select its subtitles.')
    if(long.length>1)errors.push('Opening the first interview. Select another recording from the interview list.')
  }else for(const file of captions){
    try{
      if(file.size>1000000)throw Error('SRT exceeds 1 MB.')
      items.push({cues:parseSRT(await file.text())})
    }catch(e){errors.push(file.name+' — '+e.message)}
  }
  modal.oncancel=null
  if(items.length)commit(()=>{
    const before=f
    for(const a of items){
      if(a.cues){
        const t=newLane('text','Subtitles')
        t.clips=a.cues;id=t.clips[0]?.id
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
  title('Project',`<div class="menu"><button id="newDraft">Create with AI · New storyboard</button><button id="newShort">Make shorts</button><button id="openInterview">Interview index &amp; batch export</button><button id="fileMotion">Motion graphics</button>${p.previous?'<button id="restoreDraft">Restore previous edit</button>':''}<button id="blank">New project</button><button id="demo">Load slider–crank example</button><button id="gear">Load 60 s gear example</button>
    <button id="voiceover">Record voice-over</button><button id="fileCC">Transcribe to captions</button><button id="srt">Download subtitles (.srt)</button>
    <button id="still">Save preview frame (.png)</button><button id="benchmark">Run 1080p benchmark</button></div>
    <p>One project is saved in this browser. Keep your original files. Clearing site data removes this edit.</p>${foot}`)
  $('back').onclick=close
  $('newDraft').onclick=()=>openDirector(api)
  $('newShort').onclick=()=>shortPanel(api)
  $('openInterview').onclick=()=>interviewPanel(api)
  $('fileMotion').onclick=()=>motionPanel(api)
  if(p.previous)$('restoreDraft').onclick=()=>{
    commit(()=>{p=p.previous;f=0;id=null});close()
  }
  for(const action of ['blank','demo','gear'])$(action).onclick=()=>{
    title('Replace this project?','<p>The current timeline and its local media will be removed. This cannot be undone.</p><footer><button id="back">Cancel</button><button id="replace" class="primary">Replace</button></footer>')
    $('back').onclick=close
    $('replace').onclick=()=>{
      clearMedia();p=action==='gear'?designLesson():project(action==='demo');f=0;id=all(p).find(c=>c.kind==='model')?.id
      undo.length=redo.length=0;blocked=false;close();refresh();persist()
    }
  }
  $('srt').disabled=!subtitles(p)
  $('srt').onclick=()=>{saveAs(new Blob([subtitles(p)],{type:'text/plain'}),'.srt');close()}
  $('benchmark').onclick=()=>exportPanel(api,true)
  $('still').onclick=()=>{screen.toBlob(b=>saveAs(b,'.png'));close()}
  $('fileCC').onclick=()=>transcribePanel(api)
  $('voiceover').onclick=()=>recordPanel(api,true)
}
function dismiss(){
  if(narrow.matches)$('inspector').hidden=$('library').hidden=true
}
function hidePanels(){$('inspector').hidden=$('library').hidden=narrow.matches}
hidePanels();narrow.onchange=hidePanels
$('closeIns').onclick=()=>$('inspector').hidden=true
$('toggleIns').onclick=()=>{if(narrow.matches)$('library').hidden=true;$('inspector').hidden=!$('inspector').hidden}
$('toggleBin').onclick=()=>{if(narrow.matches)$('inspector').hidden=true;$('library').hidden=!$('library').hidden}
$('file').onclick=fileMenu
$('interviewsButton').onclick=()=>interviewPanel(api)
$('shorts').onclick=()=>shortPanel(api)
$('graphics').onclick=()=>motionPanel(api)
$('createAI').onclick=()=>openDirector(api)
$('name').onchange=()=>commit(()=>p.name=$('name').value.trim()||'Untitled edit')
$('undo').onclick=()=>history(undo,redo)
$('redo').onclick=()=>history(redo,undo)
$('play').onclick=play
$('first').onclick=()=>seek(0)
$('next').onclick=()=>seek(f+1)
$('prev').onclick=()=>seek(f-1)
$('ratio').onchange=()=>commit(()=>changeView(p,$('ratio').value==='tall'))
$('guides').onclick=()=>$('guides').setAttribute('aria-pressed',String(!($('safe').hidden=!$('safe').hidden)))
$('loop').onclick=()=>$('loop').setAttribute('aria-pressed',String(loop=!loop))
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $('monitor').requestFullscreen()}
  catch{notify('Full screen is unavailable here.')}
}
$('drop').onclick=$('import').onclick=()=>$('files').click()
$('files').onchange=()=>{importFiles([...$('files').files]);$('files').value=''}
document.ondragover=e=>{e.preventDefault();if(!modal.open)document.body.classList.add('over')}
document.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('over')}
document.ondrop=e=>{e.preventDefault();document.body.classList.remove('over');importFiles([...e.dataTransfer.files])}
$('text').onclick=()=>{commit(()=>put(make('text','Your caption',f,90,{size:52,y:35,highlight:'caption',color:'#ff594d'})));dismiss();$('inspector').hidden=false;document.querySelector('textarea').select()}
$('design').onclick=()=>designPanel(api)
$('lesson').onclick=()=>{fileMenu();$('gear').click()}
$('transcribe').onclick=()=>transcribePanel(api)
$('model').onclick=()=>{commit(()=>put(make('model','Slider–crank',f,180,{...modelDefaults})));dismiss()}
$('split').onclick=()=>{if(!api.selected||!active(api.selected,f)||api.selected.start===f)return;commit(()=>id=split(p,id,f))}
$('delete').onclick=()=>{if(api.selected)commit(()=>{const t=api.lane;t.clips=t.clips.filter(c=>c.id!==id);id=null})}
$('duplicate').onclick=()=>{
  const c=api.selected
  if(!c)return
  const q={...structuredClone(c),start:end(c),id:uid()}
  if(!fit(api.lane,q)){notify('Make room after this clip first.');return}
  commit(()=>{insert(p,q,api.lane.id);id=q.id;f=q.start})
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
  const action=e.metaKey||e.ctrlKey?({z:e.shiftKey?'redo':'undo',y:'redo',d:'duplicate'})[key]:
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
    const saved=await restore()
    if(saved){p=saved;id=all(p).find(c=>c.kind==='model')?.id||all(p)[0]?.id;$('saveStatus').textContent='Saved locally'}
  }catch(e){blocked=true;$('saveStatus').textContent='Autosave off';notify('Could not restore this session. Start a new project to reset storage.')}
  if(!$('saveStatus').textContent){
    const options=new URLSearchParams(location.search)
    f=clamp(parseInt(options.get('frame'))||0,0,duration(p)-1)
    if(options.get('lesson')==='gear')id=all(p).find(c=>c.kind==='model'&&active(c,f))?.id||id
    p.tall=options.get('vertical')==='1'
    if(options.get('guides')==='1')$('guides').click()
    if(options.get('library')==='0'&&p.tracks[0]){
      $('library').hidden=true
      id=p.tracks[0].clips.find(c=>active(c,f))?.id||id
    }
  }
  const thumb=document.createElement('canvas')
  thumb.width=112;thumb.height=64
  renderModel(thumb.getContext('2d'),112,64,0,modelDefaults)
  $('thumb').replaceChildren(thumb)
  wireTimeline(api);refresh()
  findRecentInterview().catch(()=>{}) // A blocked index must not disable the editor.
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
init().catch(e=>{document.body.inert=false;notify(e.message);console.error(e)})
