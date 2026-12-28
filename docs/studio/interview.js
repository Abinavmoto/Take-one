import {all,end,frameText,FPS,uid,parseSRT,duration} from './edit.js'
import {ingest,media} from './media.js'
import {approvedRanges,buildShort} from './cuts.js'
import {speechKey,indexInterview,loadWindows,deleteWindows,interviewWindows} from './interview-index.js'
import {mergeWindows,rankInterview,searchInterview,reviewContext} from './interview-rank.js'
import {bindSource,fingerprint,get,list,put,remove,saveDraft} from './interview-store.js'
import {download,draftAudio,jsonBlob,outputJobs,runBatch} from './interview-batch.js'
import {fillerRanges} from './transcribe-engine.js'
import {trackSource} from './tracking.js'

const time=f=>frameText(f).slice(0,-3)
const seconds=f=>Number((f/FPS).toFixed(3))
const message=e=>e.name==='QuotaExceededError'?'Storage full. Back up the transcript and free local space before resuming.':e.message
const pick=(id,text,accept,multiple=false)=>'<label class="ivFile">'+text+'<input type="file" id="'+id+'" accept="'+accept+'" '+(multiple?'multiple':'')+'></label>'
const options=(items)=>items.map(([v,label])=>'<option value="'+v+'">'+label+'</option>').join('')
const languages=options([['en','English · 47 MB'],['ta','Tamil · 149 MB']])
const template=`
<div id="interviews">
  <div class="ivRow ivSource">
    <select id="ivSource" aria-label="Local interviews"><option value="">Select an interview</option></select>
    ${pick('ivFile','Choose video','video/*')}
    ${pick('ivSrt','Load SRT','.srt')}
    <select id="ivLanguage" aria-label="Transcript">${languages}</select>
    <select hidden id="ivFill" aria-label="Fill gaps with"><option value="en">Fill · English</option><option value="ta">Fill · Tamil</option></select>
    <button class="primary" id="ivStart">Index full interview</button>
    <button class="outline" hidden id="ivPause">Pause</button>
  </div>
  <div class="ivRow ivInfo"><span id="ivCoverage"></span><span id="ivStatus" role="status"></span></div>
  <progress id="ivProgress" max="1" hidden></progress>
  <details id="ivStorage"><summary>Local files and recovery</summary>
    <div class="ivRow">
      <button id="ivLink">Link original file</button>
      ${pick('ivPack','Use local speech files','.js,.mjs,.wasm,.txt,.gz,.onnx',true)}
      <button id="ivBackup">Back up index</button>${pick('ivRestore','Load index or draft','.json')}
      <button id="ivDelete">Delete transcript</button><span id="ivSpace"></span>
    </div>
    <p>Video stays on your device. Keep the original to relink after reload. First use downloads the verified speech pack unless supplied locally. Back up before clearing browser storage.</p>
    <p id="ivErrors"></p>
  </details>
  <div class="ivWork">
    <section>
      <div class="ivRow">
        <input type="search" id="ivQuery" aria-label="Search exact phrase" placeholder="Search transcript, e.g. first principles" maxlength="180">
        <select id="ivGoal" aria-label="Target length">${[15,30,45,60,90].map(n=>'<option '+(n===45?'selected':'')+' value="'+n+'">'+n+' s</option>').join('')}</select>
      </div>
      <div class="ivRow">
        <input id="ivFocus" placeholder="Focus words instead of theme vocabulary" aria-label="Focus words" maxlength="140">
        <button id="ivBrowse" class="outline">Transcript</button>
      </div>
      <div id="ivResults"></div>
    </section>
    <section>
      <video controls playsinline preload="metadata" id="ivPreview"></video>
      <div class="ivRow"><label>In (s)<input type="number" step=".001" id="ivIn"></label><label>Out (s)<input type="number" step=".001" id="ivOut"></label>
        <button class="outline" id="ivListen">Play cut</button><button id="ivContext">±15 s</button>
      </div>
      <div class="ivRow"><button id="ivBefore">Include lead-in</button><button id="ivAfter">Extend to pause</button><button id="ivReject">Dismiss</button><span id="ivLength"></span></div>
      <aside id="ivReview" hidden>
        <div id="ivRisks" role="status"></div>
        <div class="ivRow">
          <button id="ivInclude">Include context</button>
          <label id="ivAckRow"><input type="checkbox" id="ivAck"> I reviewed the context and want this cut</label>
        </div>
      </aside>
      <div id="ivText"></div>
      <div class="ivRow">
        <select aria-label="Look" id="ivLook"><option value="cinema">Cinematic</option><option value="bold">Kinetic</option><option value="clean">Clean</option></select>
        <label><input type="checkbox" id="ivTrack"> Covryn</label>
        <label><input type="checkbox" id="ivSilent"> Silent</label>
        <button class="outline" id="ivSave">Save draft</button><button class="primary" id="ivEdit">Edit timeline</button>
      </div>
    </section>
  </div>
  <details id="ivQueue"><summary>Saved drafts and batch export <span id="ivCount"></span></summary>
    <p>Check the framing, speaker and meaning in each draft. Select reviewed drafts for export. Reuse the same folder to resume.</p>
    <div id="ivDrafts"></div>
    <div class="ivRow">
      <select id="ivAspect" aria-label="Export views"><option value="tall">9:16</option><option value="wide">16:9</option><option value="both">Both</option></select>
      <select id="ivSize" aria-label="Resolution"><option>1080</option><option>720</option><option>360</option></select>
      <select id="ivMode" aria-label="Encoder"><option value="balanced">Blood H.264</option><option value="compact">Compact</option></select>
      <button id="ivExport" class="primary">Export selected</button>
    </div><div id="ivDownloads" class="ivRow"></div>
  </details>
  <footer><span id="ivHint">Edits save locally.</span><button id="ivJump">Drafts &amp; export</button><button id="ivClose">Close</button></footer>
</div>`

// Use SRT text wherever it exists. An explicitly requested speech pass can
// supply uncovered intervals but must never overwrite a supplied caption.
export function fillGaps(captions,speech){
  let i=0
  const extra=speech.filter(c=>{
    while(i<captions.length&&end(captions[i])<=c.start)i++
    return !captions[i]||captions[i].start>=end(c)
  })
  return [...captions,...extra].sort((a,b)=>a.start-b.start)
}
function validateCues(cues,len){
  if(!Array.isArray(cues)||cues.length>100000||cues.some((c,i)=>!Number.isSafeInteger(c.start)||c.start<0||
    !Number.isSafeInteger(c.len)||c.len<1||end(c)>len||typeof c.text!=='string'||i&&end(cues[i-1])>c.start))
    throw Error('Check caption order and times against this recording.')
}
export function interviewPanel(api,initial,supplied,resumeDigest){
  const {title,modal,esc}=api
  title('Interview index',template)
  const el=id=>modal.querySelector('#iv'+id),v=el('Preview')
  let asset,source,record,cues=[],words=[],windows=[],rows=[],busy='',controller,paused=false
  let sequence=0,listenEnd,theme='motivation',browse=false,selection,renderId=0,limit=5
  const corpus=()=>source.digest+'/'+record.mode
  const say=text=>{
    el('Status').textContent=text
    if(busy==='batch')el('Hint').textContent=text
  }
  const progress=(msg,fraction)=>{
    say(msg)
    if(Number.isFinite(fraction))el('Progress').value=fraction
    else el('Progress').removeAttribute('value')
  }
  const interval=()=>[Math.round(el('In').valueAsNumber*FPS),Math.round(el('Out').valueAsNumber*FPS)]
  const valid=()=>{
    const [start,stop]=interval()
    if(!source||!Number.isInteger(start)||start<0||!Number.isInteger(stop)||stop<=start||stop>source.len||stop-start>296*FPS)
      throw Error('Choose a source range between one frame and 296 seconds.')
    return [start,stop]
  }
  let reviewed
  function context(start,stop){
    const missing=record?.mode!=='srt'&&windows.length?
      interviewWindows(source.len).filter(w=>!windows.some(x=>x.start===w.start)):[]
    return reviewContext(cues,start,stop,{length:source.len,missing})
  }
  function updateReview(){
    const [start,stop]=interval()
    const check=source&&record&&Number.isInteger(start)&&Number.isInteger(stop)?
      context(start,stop):{flags:[],blocked:true}
    // Review is scoped to the exact source, transcript and selected range.
    // Changing a boundary and then moving it back also clears the checkbox.
    const key=JSON.stringify([source?.digest,record?.mode,start,stop,check.flags])
    if(reviewed!==key)reviewed=null
    el('Ack').checked=reviewed===key
    el('Review').hidden=!check.flags.length
    el('Risks').textContent=check.flags.join(' ')
    el('AckRow').hidden=!!check.blocked
    el('Include').hidden=!check.include
    const allowed=!check.blocked&&(!check.flags.length||reviewed===key)
    el('Save').disabled=el('Edit').disabled=!asset||!!busy||!allowed
    return {...check,allowed,key}
  }
  el('Ack').onchange=()=>{
    const accept=el('Ack').checked
    reviewed=accept?updateReview().key:null
    updateReview()
  }
  el('Include').onclick=()=>{
    const {include}=updateReview()
    if(include)extend(...include)
  }
  function extend(first,last){
    const check=context(first,last)
    if(check.blocked)return say(check.flags.join(' '))
    if(!selection)selection={manual:true}
    setRange(first,last)
  }
  function controls(){
    for(const id of ['File','Source','Restore','Pack','Language','Fill'])el(id).disabled=!!busy
    for(const id of ['Srt','Delete','Backup'])el(id).disabled=!source||!!busy
    for(const id of ['Start','Save','Edit','Track','Listen','Context','Export'])el(id).disabled=!asset||!!busy
    if(busy==='speech')el('Listen').disabled=el('Context').disabled=false
    el('Link').hidden=!window.showOpenFilePicker
    el('Link').disabled=!!busy
    el('Link').textContent=source?.handle?'Reopen linked video':'Link original file'
    el('Fill').hidden=record?.mode!=='srt'
    el('Pause').hidden=busy!=='speech'
    el('Close').textContent=busy?'Stop':'Close'
    el('Progress').hidden=!busy
    el('Drafts').inert=!!busy
    el('Start').textContent=record?.mode==='srt'?'Fill SRT gaps':windows.length?'Resume index':'Index full interview'
    if(asset&&record&&(record.mode!=='srt'||record.fill===el('Fill').value)&&windows.length===interviewWindows(asset.len).length){
      el('Start').textContent='Indexed';el('Start').disabled=true
    }
    updateReview()
  }
  async function run(kind,task){
    if(busy)return
    busy=kind;paused=false;controller=new AbortController()
    if(kind!=='batch')el('Hint').textContent='Edits save locally.'
    const signal=controller.signal
    v.pause();controls()
    try{await task(signal)}
    catch(e){say(signal.aborted?'Stopped. Saved checkpoints and drafts are available.':message(e))}
    finally{busy='';controls()}
  }
  const close=()=>{if(busy)controller.abort();else api.close()}
  modal.oncancel=e=>{e.preventDefault();close()}
  modal.addEventListener('close',()=>{
    controller?.abort();modal.oncancel=null
    v.pause();v.removeAttribute('src');v.load()
    api.refresh()
  },{once:true})
  el('Close').onclick=close
  el('Jump').onclick=()=>{el('Queue').open=true;el('Queue').scrollIntoView({block:'center'})}
  el('Pause').onclick=()=>{paused=true;say('Pausing after this checkpoint…')}
  async function sources(){
    const picker=el('Source')
    picker.replaceChildren(new Option('Select an interview',''))
    for(const a of media.values())if(a.kind==='video'&&!a.interviewDigest)picker.add(new Option(a.name,'video:'+a.id))
    for(const item of await list('sources'))picker.add(new Option(item.name+' · '+time(item.len),item.digest))
    picker.value=source?.digest||''
  }
  function coverage(){
    const total=windows.reduce((n,w)=>n+w.end-w.start,0)
    el('Coverage').textContent=!source?'Local only':(record?.mode==='srt'?'SRT':time(total))+' / '+time(source.len)+' · '+cues.length+' lines'
    if(source&&record){
      const detail=record.mode==='srt'?cues.length+' subtitle lines':
        total===source.len?'Index complete':total?time(total)+' / '+time(source.len):'Ready to index'
      api.recentInterview?.(source,asset?detail:'Relink video · '+detail)
    }
  }
  function rebuild(){
    const merged=mergeWindows(windows)
    words=merged.words
    const lines=record.mode==='srt'?fillGaps(record.cues||[],merged.cues):merged.cues
    cues=lines.map(c=>({...c,...record.edits?.[c.start+'-'+end(c)]}))
    reviewed=null;updateReview()
    coverage()
  }
  async function loadTranscript(mode){
    windows=[];selection=null;words=[];cues=[]
    record=await get('transcripts',source.digest+'/'+mode)||{mode,edits:{}}
    const language=mode==='srt'?record.fill:mode
    if(language){
      const key=speechKey(source.digest,language)
      if(record.speech&&record.speech!==key)record.edits={}
      record.speech=key
      windows=await loadWindows(key)
    }
    source.mode=mode
    source.lastOpened=Date.now()
    await put('sources',source.digest,source)
    rebuild()
    el('Language').innerHTML=languages+(source.srt?'<option value="srt">Timed SRT</option>':'')
    el('Language').value=mode
    el('Fill').value=record.fill||'en'
    el('Errors').textContent=''
    el('Query').value='';el('Text').replaceChildren()
    browse=false;limit=5
    await results()
    if(!selection)setRange(0,Math.min(source.len,45*FPS))
    say(!asset?'Choose the matching video to play or edit this index.':
      mode==='srt'?'Timed subtitles ready. Filling gaps runs local speech across the recording.':
      windows.length?'Saved checkpoints loaded.':'Select Index full interview or load a timed SRT.')
  }
  async function openSource(a,meta,signal,srt){
    const digest=meta?.digest||a.interviewDigest||await fingerprint(a.blob,{signal,progress})
    source=meta||await get('sources',digest)||{digest,id:a.id,name:a.name,len:a.len,mode:'en'}
    asset=a||[...media.values()].find(x=>x.interviewDigest===digest)
    if(!asset&&source.handle){
      try{
        if(await source.handle.queryPermission({mode:'read'})==='granted'){
          const file=await source.handle.getFile()
          if(await fingerprint(file,{signal,progress})===digest)asset=await ingest(file,file.name,0,source.id,'video')
        }
      }catch(e){signal.throwIfAborted()} // File moved or browser permission expired.
    }
    if(asset){
      if(asset.len!==source.len)throw Error('Source duration changed. Check the file.')
      asset.interviewDigest=digest
      v.src=asset.url
    }else{
      v.removeAttribute('src')
      el('Storage').open=true
    }
    await loadTranscript(source.mode)
    await sources()
    await drafts()
    if(srt)await loadSRT(srt,signal)
  }
  async function loadSRT(f,signal){
    if(!source)throw Error('Select a video first.')
    if(f.size>5000000)throw Error('Use a timed SRT up to 5 MB.')
    const raw=parseSRT(await f.text(),source.len)
    if(!raw.length||raw.length>16000)throw Error('Use 1–16,000 SRT cues.')
    const hash=await fingerprint(f,{signal})
    const key=source.digest+'/srt'
    const old=await get('transcripts',key)
    if(old?.hash!==hash){
      if(old&&!confirm('Replace the current subtitles and their corrections with this SRT? Saved drafts will keep their existing captions.')){
        return say('Kept the existing subtitles.')
      }
      const lines=raw.map(c=>({start:c.start,len:c.len,text:c.name}))
      await put('transcripts',key,{mode:'srt',hash,cues:lines,edits:{}})
    }
    source.srt=true
    await loadTranscript('srt')
  }
  el('Source').onchange=()=>run('load',async signal=>{
    const id=el('Source').value
    if(!id){
      v.removeAttribute('src');v.load()
      asset=source=record=selection=null;cues=[];windows=[];words=[];rows=[]
      el('Text').replaceChildren();el('Drafts').replaceChildren();el('Count').textContent=''
      el('Language').innerHTML=languages
      el('In').value=el('Out').value=el('Length').textContent=el('Query').value=''
      await results();coverage();say('Choose a new recording.');return
    }
    if(id.startsWith('video:'))return openSource(media.get(id.slice(6)),null,signal)
    await openSource(null,await get('sources',id),signal)
  })
  const onFile=(id,callback)=>el(id).onchange=()=>{
    const file=el(id).files[0];el(id).value=''
    if(file)run('load',signal=>callback(file,signal))
  }
  async function linkFile(f,signal,expected){
    const digest=await fingerprint(f,{signal,progress})
    const meta=await get('sources',digest)
    if((expected&&digest!==expected)||(source&&!asset&&source.digest!==digest))throw Error('This file does not match the selected interview. Choose the original or open a new index.')
    const a=[...media.values()].find(x=>x.interviewDigest===digest)||await ingest(f,f.name,0,meta?.id,'video')
    signal.throwIfAborted()
    a.interviewDigest=digest
    await openSource(a,meta,signal)
  }
  onFile('File',linkFile)
  el('Link').onclick=()=>run('load',async signal=>{
    let handle=source?.handle
    if(handle){
      try{
        if(await handle.requestPermission({mode:'read'})==='granted'){
          const file=await handle.getFile()
          await linkFile(file,signal,source.digest)
          return
        }
      }catch(e){signal.throwIfAborted()}
      delete source.handle
      await put('sources',source.digest,source)
      return say('Could not reopen the link. Choose Link original file to select the video again.')
    }
    ;[handle]=await window.showOpenFilePicker({multiple:false})
    const file=await handle.getFile()
    await linkFile(file,signal)
    source.handle=handle
    await put('sources',source.digest,source)
    say('Linked locally. Your browser may request access on the next visit.')
  })
  onFile('Srt',loadSRT)
  el('Language').onchange=()=>{if(source)run('load',()=>loadTranscript(el('Language').value))}
  el('Fill').onchange=controls
  el('Start').onclick=()=>run('speech',async signal=>{
    const language=record.mode==='srt'?el('Fill').value:record.mode
    if(record.mode==='srt'){
      if(record.fill!==language){
        windows=await loadWindows(speechKey(source.digest,language))
        rebuild()
      }
      record.fill=language
    }
    record.speech=speechKey(source.digest,language)
    await put('transcripts',corpus(),record)
    navigator.storage?.persist?.().catch(()=>{})
    const result=await indexInterview(asset,{key:record.speech,language,signal,progress,
      files:[...el('Pack').files],shouldPause:()=>paused,onWindow:async w=>{
        windows=windows.filter(x=>x.start!==w.start).concat(w)
        rebuild();await results()
      }})
    windows=result.windows
    rebuild();await results()
    const failures=result.failures.map(f=>time(f.start)+' – '+time(f.end)+' · '+f.error)
    el('Errors').textContent=failures.join(' / ')
    if(failures.length)el('Storage').open=true
    say(failures.length?failures.length+' gaps. Resume to retry.':result.paused?'Paused. Resume here or after reload.':
      'Indexed locally. '+windows.filter(w=>w.silent).length+' silent intervals · '+words.length+' words.')
  })

  function setRange(start,stop){
    reviewed=null
    el('In').value=seconds(start);el('Out').value=seconds(stop)
    if(asset&&v.src){v.pause();v.currentTime=start/FPS}
    showText().catch(e=>say(e.message))
  }
  function select(item,category){
    selection=item;theme=category
    setRange(item.start,item.end)
    for(const b of el('Results').querySelectorAll('[data-range]'))b.setAttribute('aria-pressed',String(b.dataset.range===item.start+'-'+item.end))
  }
  async function results(){
    const id=++sequence,query=el('Query').value.trim(),goal=+el('Goal').value*FPS
    const box=el('Results'),keywords=el('Focus').value,lines=cues,current=record
    const highlights=!query&&!browse
    el('Browse').textContent=browse?'Highlights':'Transcript'
    el('Reject').disabled=!highlights||!selection||selection.manual
    if(!cues.length){
      box.innerHTML='<div class="ivEmpty"><b>Search a whole conversation</b><p>Choose a video. Load timed subtitles for immediate results, or index speech locally in two-minute checkpoints.</p><p>Keep the tab open while indexing. You can resume after closing it.</p></div>'
      return
    }
    // Dismiss suggestions, never the transcript. Ask for one extra visible
    // result so the last page stops at the actual end of the list.
    const dismissed=new Set(highlights?record.dismissed:[])
    const n=highlights?limit:limit*10
    const groups=highlights?
      await Promise.all([['Motivational','motivation'],['Engineering','engineering']].map(async ([name,key])=>
        [name,key,await rankInterview(lines,goal,{theme:key,keywords,limit:n+1+dismissed.size})])):
      [[query?'Phrase matches':'Transcript','story',query?searchInterview(lines,query,n+1):lines.slice(0,n+1).map(c=>({
        ...c,end:end(c),reason:c.speaker||'',flags:c.uncertain||c.seam?['Check words']:[]
      }))]]
    if(id!==sequence||record!==current||cues!==lines||!box.isConnected)return
    const position=box.scrollTop
    box.replaceChildren()
    const grid=document.createElement('div')
    grid.className=groups.length>1?'ivColumns':''
    let more=false,first
    for(const [label,category,picks] of groups){
      const section=document.createElement('div')
      section.innerHTML='<h3>'+label+'</h3>'
      const visible=picks.filter(item=>!dismissed.has(item.start+'-'+item.end))
      if(visible.length>n)more=true
      if(!visible.length)section.insertAdjacentHTML('beforeend','<p>No match. Try fewer words or browse the transcript.</p>')
      for(const item of visible.slice(0,n)){
        const b=document.createElement('button')
        b.dataset.range=item.start+'-'+item.end
        b.setAttribute('aria-pressed',String(selection?.start===item.start&&selection.end===item.end))
        b.innerHTML='<strong>'+time(item.start)+' · '+seconds(item.end-item.start)+' s</strong><span>'+esc(item.text)+'</span><small>'+esc(item.reason)+'</small>'+
          (item.flags.length?'<em>'+esc(item.flags.join(' · '))+'</em>':'')
        b.onclick=()=>{select(item,category);el('Reject').disabled=!highlights}
        section.append(b)
        first??=[item,category]
      }
      grid.append(section)
    }
    box.append(grid)
    if(more){
      const b=document.createElement('button');b.textContent='Show more'
      b.onclick=()=>{limit+=5;results().catch(e=>say(e.message))}
      box.append(b)
    }
    if(dismissed.size){
      const b=document.createElement('button');b.textContent='Restore dismissed'
      b.onclick=async()=>{
        current.dismissed=[]
        try{await put('transcripts',corpus(),current);if(record===current)await results()}
        catch(e){say(message(e))}
      }
      box.append(b)
    }
    // A checkpoint changes the ranked list but never switches an active
    // selection, stops the preview or replaces an in-progress correction.
    if(!selection&&first)select(...first)
    if(!selection&&!first&&query){
      renderId++
      el('In').value='';el('Out').value='';el('Length').textContent='No match'
      updateReview()
      el('Text').replaceChildren()
    }
    el('Reject').disabled=!highlights||!selection||selection.manual
    box.scrollTop=position
  }
  function refreshSearch(){
    limit=5;selection=null
    el('Results').scrollTop=0
    results().catch(e=>say(e.message))
  }
  el('Goal').onchange=refreshSearch
  el('Query').oninput=()=>{browse=false;refreshSearch()}
  el('Focus').onchange=()=>{browse=false;el('Query').value='';refreshSearch()}
  el('Browse').onclick=()=>{browse=!browse;el('Query').value='';refreshSearch()}
  el('Reject').onclick=async()=>{
    if(!selection||selection.manual)return
    const current=record
    ;(current.dismissed??=[]).push(selection.start+'-'+selection.end)
    el('Reject').disabled=true
    try{await put('transcripts',corpus(),current);if(record===current)refreshSearch()}
    catch(e){say(message(e))}
  }
  const adjacent=(a,b)=>!a||!b||((a.section==null||b.section==null||a.section===b.section)&&b.start-end(a)<=8*FPS)
  // A padded speech edge is provisional until its neighbor commits. This
  // check is limited to the three seconds of overlap, never supplied SRTs.
  function pendingEdge(c){
    if(c.section==null||busy!=='speech')return false
    return interviewWindows(source.len).some(w=>w.start<end(c)+3*FPS&&w.end>c.start-3*FPS&&
      !windows.some(x=>x.start===w.start))
  }
  async function showText(){
    updateReview()
    const id=++renderId,[start,stop]=interval(),current=record
    const box=el('Text')
    el('Length').textContent=stop>start?seconds(stop-start)+' s':'Check range'
    const lines=cues.filter(c=>end(c)>start&&c.start<stop)
    const before=cues.findLast(c=>end(c)<=start),after=cues.find(c=>c.start>=stop)
    box.replaceChildren()
    const neighbor=(label,c)=>{
      if(!c)return
      const p=document.createElement('p')
      p.textContent=label+' · '+c.text
      box.append(p)
    }
    if(before&&start-end(before)<=8*FPS&&adjacent(before,lines[0]))neighbor('Before',before)
    for(const c of lines.slice(0,150)){
      const row=document.createElement('div')
      row.className='ivLine'
      row.innerHTML='<button title="Play this line">'+time(c.start)+'</button><input aria-label="Speaker" placeholder="Who?" maxlength="60" value="'+esc(c.speaker)+'"><textarea rows="2" aria-label="Correct transcript">'+esc(c.text)+'</textarea>'
      if(c.uncertain||c.seam)row.classList.add('ivCheck')
      row.querySelector('button').onclick=()=>listen(c.start,end(c))
      const name=row.querySelector('input'),text=row.querySelector('textarea')
      const key=c.start+'-'+end(c)
      const live=()=>cues.find(x=>x.start===c.start&&end(x)===end(c))
      name.onfocus=text.onfocus=()=>{
        if(!selection)selection={manual:true}
        if(!live()){
          say('The join changed. Review the updated timing before correcting this line.')
          showText().catch(e=>say(message(e)))
          return
        }
        name.readOnly=text.readOnly=pendingEdge(c)
        if(text.readOnly)say('This line is at an unfinished join. Edit it after the next checkpoint.')
      }
      name.onchange=text.onchange=async()=>{
        if(record!==current)return
        // The next checkpoint may have rebuilt the cue objects while this
        // field had focus. Patch the current cue, not the old snapshot.
        const line=live()
        if(!line)return say('The join changed. Copy this correction, then reselect the range.')
        const change={speaker:name.value.trim(),text:text.value.trim()}
        if(!change.text){text.value=line.text;return}
        Object.assign(line,change)
        reviewed=null;updateReview()
        current.edits[key]=change
        for(const input of box.querySelectorAll('[data-remove]')){
          if(input.word.start>=line.start&&input.word.end<=end(line))input.closest('label').remove()
        }
        try{
          await put('transcripts',corpus(),current)
          if(record!==current)return
          await results()
          if(!busy)say('Correction saved. Existing drafts stay unchanged.')
        }
        catch(e){say(message(e))}
      }
      box.append(row)
    }
    if(lines.length>150)neighbor('Showing the first 150 lines',{text:'Shorten the range to review more.'})
    if(after&&after.start-stop<=8*FPS&&adjacent(lines.at(-1),after))neighbor('After',after)
    const span=words.filter(w=>w.start>=start&&w.end<=stop)
    if(!span.length)return
    const fillers=await fillerRanges(span,{language:record.fill||record.mode})
    if(id!==renderId||record!==current)return
    for(const w of fillers){
      const cue=lines.find(c=>w.start>=c.start&&w.end<=end(c))
      if(!cue||record.mode==='srt'&&cue.section==null||record.edits[cue.start+'-'+end(cue)])continue
      const label=document.createElement('label')
      label.innerHTML='<input type="checkbox" data-remove> Remove '+esc(w.text)+' · '+time(w.start)
      label.querySelector('input').word={...w,occurrence:span.filter(x=>x.start>=cue.start&&x.end<=w.start&&x.text===w.text).length}
      box.append(label)
    }
  }
  for(const key of ['In','Out']){
    el(key).oninput=()=>{
      reviewed=null;updateReview()
      selection={manual:true}
      el('Reject').disabled=true
      for(const b of el('Results').querySelectorAll('[data-range]'))b.setAttribute('aria-pressed','false')
    }
    el(key).onchange=()=>showText().catch(e=>say(message(e)))
  }
  el('Before').onclick=()=>{
    const [start,stop]=interval(),c=cues.findLast(x=>x.start<start)
    const first=cues.find(x=>end(x)>start&&x.start<stop)
    if(!c||start-end(c)>8*FPS||!adjacent(c,first))return say('No nearby indexed lead-in.')
    if(stop-c.start>296*FPS)return say('Trim the end before adding the lead-in.')
    extend(c.start,stop)
  }
  el('After').onclick=()=>{
    const [start,stop]=interval()
    const i=cues.findIndex(c=>end(c)>stop)
    if(i<0||cues[i].start-stop>8*FPS||!adjacent(cues[i-1],cues[i]))return say('No nearby indexed continuation.')
    let j=i
    while(j+1<cues.length&&adjacent(cues[j],cues[j+1])&&cues[j+1].start-end(cues[j])<=12&&
      !/[.!?…।]["'”]?\s*$/u.test(cues[j].text))j++
    if(end(cues[j])-start>296*FPS)return say('No nearby pause. Set the out-point manually.')
    extend(start,end(cues[j]))
  }
  function listen(start,stop){
    if(!asset)return say('Relink the original video to play this range.')
    if(!Number.isFinite(start)||stop<=start)return
    listenEnd=stop/FPS
    v.currentTime=start/FPS;v.play().catch(e=>say(e.message))
  }
  v.ontimeupdate=()=>{if(listenEnd&&v.currentTime>=listenEnd){v.pause();listenEnd=null}}
  v.onpause=()=>{listenEnd=null}
  for(const [id,pad] of [['Listen',0],['Context',450]])el(id).onclick=()=>{
    try{const [a,b]=valid();listen(Math.max(0,a-pad),Math.min(source.len,b+pad))}catch(e){say(e.message)}
  }

  async function drafts(){
    rows=await list('drafts',source.digest+'/')
    el('Count').textContent=' · '+rows.length
    el('Jump').textContent='Drafts & export · '+rows.length
    const box=el('Drafts')
    box.replaceChildren()
    for(const row of rows){
      const {draft}=row,s=draft.shortSource
      const line=document.createElement('div')
      line.className='ivRow'
      line.innerHTML='<label><input type="checkbox" data-job> '+time(s.first)+' · '+seconds(duration(draft))+' s · '+esc(draft.name)+'</label><button class="outline">Open</button><button>Remove</button>'
      const [edit,drop]=line.querySelectorAll('button')
      const check=line.querySelector('input')
      check.value=row.revision
      const approval='review/'+row.key
      check.checked=(await get('outputs',approval))===row.revision
      check.onchange=()=>put('outputs',approval,check.checked?row.revision:null).catch(e=>say(e.message))
      edit.disabled=!asset
      edit.onclick=()=>run('load',signal=>openSavedDraft(draft,signal))
      drop.disabled=api.p.interview?.id===draft.interview.id
      drop.title=drop.disabled?'Open a different edit before removing this draft.':''
      drop.onclick=()=>run('load',async()=>{
        if(!confirm('Remove this saved draft? Exported movies will remain.'))return
        await remove('drafts',row.key);await drafts()
      })
      box.append(line)
    }
  }
  async function openSavedDraft(draft,signal){
    // Timeline edits may have changed or split the original source span.
    // Recheck each retained run in playback order, including on duplicate open.
    const bound=bindSource(draft,asset),runs=[]
    for(const c of all(bound).filter(c=>c.src===asset.id).sort((a,b)=>a.start-b.start)){
      const prev=runs.at(-1)
      if(prev&&prev[1]===c.off)prev[1]+=c.len
      else runs.push([c.off,c.off+c.len])
    }
    const warnings=new Set()
    if(draft.interview.mode!==record.mode||!cues.length)
      warnings.add('The original transcript is unavailable or different.')
    else for(const [first,last] of runs)for(const flag of context(first,last).flags)warnings.add(flag)
    if(warnings.size&&!confirm([...warnings].join(' ')+' Open this saved cut for review?'))return
    await openDraft(bound,signal)
  }
  async function openDraft(draft,signal){
    await draftAudio(draft,{signal,progress,preview:true})
    signal.throwIfAborted()
    api.applyDraft(draft)
  }
  async function build(signal,edit){
    const [first,last]=valid()
    const review=updateReview()
    if(!review.allowed)throw Error('Review the context before using this cut.')
    const saved=rows.find(r=>r.draft.shortSource.first===first&&r.draft.shortSource.last===last&&r.draft.interview.mode===record.mode)
    if(saved&&!confirm('This excerpt is already saved. Make a separate draft?')){
      if(edit)await openSavedDraft(saved.draft,signal)
      else {el('Queue').open=true;say('Kept the saved draft.')}
      return
    }
    const removed=Array.from(el('Text').querySelectorAll('[data-remove]:checked'),b=>b.word)
    const ranges=await approvedRanges(first,last,removed)
    const tracking=el('Track').checked?await trackSource(asset,{start:first,len:last-first,signal,progress}):undefined
    const draft=buildShort({main:asset,first,last,ranges,tracking,cues,removed,theme,keywords:el('Focus').value,
      format:'tall',look:el('Look').value})
    if(el('Silent').checked)for(const c of all(draft))if(c.src===asset.id)c.volume=0
    draft.interview={digest:source.digest,id:uid(),mode:record.mode}
    signal.throwIfAborted()
    const finalCheck=updateReview()
    if(!finalCheck.allowed||review.key!==finalCheck.key)throw Error('The cut changed. Review it again.')
    await saveDraft(draft)
    if(edit)return openDraft(draft,signal)
    await drafts();el('Queue').open=true
    say('Draft saved. Check it in the queue to include it in your batch.')
  }
  el('Edit').onclick=()=>run('edit',signal=>build(signal,true))
  el('Save').onclick=()=>run('edit',signal=>build(signal,false))
  function offer(blob,receipt,files,signal){
    return new Promise((resolve,reject)=>{
      const box=el('Downloads')
      box.replaceChildren()
      const urls=[]
      function finish(){
        signal.removeEventListener('abort',finish)
        box.replaceChildren()
        for(const url of urls)setTimeout(()=>URL.revokeObjectURL(url),5000)
        if(signal.aborted)reject(signal.reason)
        else resolve()
      }
      if(signal.aborted)return finish()
      signal.addEventListener('abort',finish,{once:true})
      for(const [name,data] of [[receipt.file,blob],...files]){
        const link=document.createElement('a')
        link.href=URL.createObjectURL(data);urls.push(link.href)
        link.textContent='Save '+name.split('.').at(-1).toUpperCase()
        link.download=name;box.append(link)
      }
      const next=document.createElement('button')
      next.textContent='Saved · continue';next.onclick=finish
      box.append(next)
      say('Download this movie before continuing. Each movie must fit in 512 MiB.')
    })
  }
  el('Export').onclick=()=>run('batch',async signal=>{
    const checked=new Set(Array.from(el('Drafts').querySelectorAll('[data-job]:checked'),b=>b.value))
    if(!checked.size)throw Error('Select reviewed drafts to export.')
    const jobs=outputJobs(rows.filter(row=>checked.has(row.revision)),{
      aspect:el('Aspect').value,mode:el('Mode').value,short:+el('Size').value})
    let dir
    if(window.showDirectoryPicker){
      try{dir=await window.showDirectoryPicker({mode:'readwrite'})}
      catch(e){if(e.name==='AbortError')return say('Folder selection cancelled.')
        if(!confirm('Folder access is unavailable. Download each movie separately instead?'))return}
    }
    const receipts=await runBatch(jobs,asset,{dir,signal,progress,onDownload:(...args)=>offer(...args,signal)})
    say(receipts.length+' outputs ready · '+[...new Set(receipts.map(x=>x.audio))].join(', '))
    if(!dir){
      const b=document.createElement('button')
      b.textContent='Save manifest';b.onclick=()=>download(jsonBlob(receipts),'take-one-manifest.json')
      el('Downloads').replaceChildren(b)
    }
  })
  el('Backup').onclick=()=>run('backup',async()=>{
    const saved=await list('drafts',source.digest+'/')
    download(jsonBlob({format:'take-one-index-v1',digest:source.digest,len:source.len,cues,words,drafts:saved.map(x=>x.draft)}),'interview-index.json')
    say('Backup includes the current transcript and drafts. Keep the video separately.')
  })
  onFile('Restore',async f=>{
    if(!asset)throw Error('Choose the original recording first.')
    if(f.size>32*1024**2)throw Error('Index backups are limited to 32 MiB.')
    const file=JSON.parse(await f.text())
    const backup=file.format==='take-one-index-v1'
    if(backup){
      if(file.digest!==source.digest||file.len!==source.len)throw Error('This backup belongs to a different source.')
      validateCues(file.cues,source.len)
    }else if(file.format!=='take-one-draft-v1')throw Error('Choose a Take One index or draft.')
    const restored=(backup?file.drafts:[file.draft]).map(p=>{
      if(p?.version!==1||!p.interview||!p.shortSource||!Array.isArray(p.tracks)||!p.tracks.length||
        all(p).some(c=>!Number.isInteger(c.start)||!Number.isInteger(c.len)||c.start<0||c.len<=0||
          !Number.isInteger(c.off)||c.off<0||!Array.isArray(c.keys)||c.src&&c.src!==p.shortSource.src||
          c.kind==='video'&&c.off+c.len>asset.len)||duration(p)>108000)
        throw Error('Invalid draft or missing linked media.')
      const copy=bindSource(p,asset)
      copy.interview.id=uid()
      return copy
    })
    if(backup&&source.srt&&!confirm('Replace the saved subtitle transcript with this backup?'))return
    if(backup){
      await put('transcripts',source.digest+'/srt',{mode:'srt',cues:file.cues,edits:{}})
      source.srt=true;await loadTranscript('srt')
    }
    for(const copy of restored)await saveDraft(copy)
    await drafts();say('Restored '+restored.length+' drafts. Backed-up text opens as timed subtitles.')
  })
  el('Delete').onclick=()=>run('delete',async()=>{
    if(!confirm('Delete this transcript and its corrections? Saved drafts are kept.'))return
    if(record.mode==='srt')source.srt=false
    else await deleteWindows(speechKey(source.digest,record.mode))
    await remove('transcripts',corpus())
    await loadTranscript(record.mode==='srt'?'en':record.mode)
  })
  el('Storage').ontoggle=async()=>{
    const stats=await navigator.storage?.estimate?.()
    if(stats)el('Space').textContent=Math.round(stats.usage/1048576)+' MiB used by this site'
  }
  run('load',async signal=>{
    if(api.p.interview)await saveDraft(api.p)
    const current=resumeDigest?null:initial||media.get(api.p.shortSource?.src)
    const digest=resumeDigest||api.p.interview?.digest
    const meta=!current&&digest&&await get('sources',digest)
    if(current||meta)await openSource(current,meta,signal,supplied)
    else{
      await sources();await results();coverage()
      say('Choose a recording or reopen an index.')
    }
  })
}
