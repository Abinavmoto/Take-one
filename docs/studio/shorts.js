import {openDelivery} from './delivery.js'
import {interviewPanel} from './interview.js'
import {media,ingest} from './media.js'
import {FPS,clamp,end,parseSRT,frameText} from './edit.js'
import {analyzeSources,speechFrames,openingSceneCut} from './analyze.js'
import {detectSpeech} from './autoedit.js'
import {recognize,fillerRanges} from './transcribe-engine.js'
import {trackSource} from './tracking.js'
import {extractAudio} from './long-audio.js'
import {approvedRanges,rankShorts,buildShort,mappedClip} from './cuts.js'

// Keep at most one transcript per imported source for repeat cuts in this
// tab. Weak keys release speech data when a project is cleared.
const recent=new WeakMap()
const seconds=f=>Number((f/FPS).toFixed(3))
const time=f=>frameText(f).slice(0,-3)
const secondsInput=(id,title,value=0)=>`<label>${title}<input type="number" step=".001" id="${id}" value="${value}"></label>`
const pick=(id,label,accept,multi=false)=>`<div class="pickAsset"><label>${label}<select id="${id}" ${multi?'multiple size="3"':''}></select></label>
  <label class="pickButton" title="Import ${label}">+<input type="file" id="${id}File" aria-label="Import ${label}" accept="${accept}" ${multi?'multiple':''}></label></div>`
export function shortPanel(api){
  const {modal,title,esc,p,selected}=api
  const saved=p.shortSource||{}
  title('Make shorts',`<div class="cutDesk">
    <fieldset id="shortForm">
      <section>
        <div class="cutTabs"><button data-tab="talk" aria-pressed="true">Talk or machine</button><button data-tab="demo" aria-pressed="false">Screen + webcam</button></div>
        ${pick('primaryAsset','Main video','video/*')}
        <button id="indexInterview" class="outline">Index full interview · search &amp; batch export</button>
        <video id="cutPreview" playsinline controls preload="metadata"></video>
        <div class="cutRow">
          ${secondsInput('cutIn','In · seconds')} ${secondsInput('cutOut','Out · seconds')}
          <button id="audition" class="outline">Play range</button>
        </div>
        <div class="cutRow marks"><button id="markIn">Set in here</button><button id="markOut">Set out here</button><output id="cutLength"></output></div>
        <details id="captureOptions"><summary>Webcam and separate mic</summary>
          ${pick('camAsset','Camera','video/*')}
          <div class="cutRow">${secondsInput('camOffset','Camera start · s')}<label>Position<select id="camSide"><option value="right">Right</option><option value="left">Left</option></select></label></div>
          ${pick('micAsset','Microphone','audio/*')}
          ${secondsInput('micOffset','Mic start · seconds')}
          <p>Use negative times for early starts. The mic replaces source sound. Check the mix on the timeline.</p>
        </details>
        <p id="captureCoverage" role="status" hidden></p>
        <div id="rangeNotice" hidden><p>Choose Index full interview above to search all speech or load a timed SRT. This quick editor reads up to five minutes of audio at playback speed. Keep the tab active.</p><label class="cutCheck"><input type="checkbox" id="useAudio" checked> Read selected audio on build</label></div>
      </section>
      <section>
        <div class="cutRow">
          <label>Find a moment<select id="theme"><option value="motivation">Motivational</option><option value="engineering">Engineering</option><option value="story">Story</option></select></label>
          <label>Target<select id="target">${[15,30,45,60,90].map(s=>`<option value="${s}" ${s===60?'selected':''}>${s} seconds</option>`).join('')}</select></label>
        </div>
        <label>Focus words<input id="keywords" maxlength="140" placeholder="Optional, e.g. failure, risk, focus"></label>
        <div class="cutRow">
          <label>Transcript<select id="cutLanguage"><option value="">Manual range</option><option value="en">English · 47 MB</option><option value="ta">Tamil · 149 MB</option><option value="srt">Timed SRT</option></select></label>
          <label class="pickButton srtPick">Load SRT<input type="file" id="cutSrt" aria-label="Load SRT" accept=".srt"></label>
        </div>
        <button id="lastHighlights" class="outline" hidden>Reuse last suggestions</button>
        <button id="findShorts" class="outline">Find highlights</button>
        <p id="cutHint">Choose a language to transcribe locally, or load subtitles. First use downloads the selected speech pack. Manual cuts need neither.</p>
        <div id="cutResults"></div>
        <div id="openCutNotice" hidden>
          <p id="openCutText"></p>
          <button type="button" id="trimOpening" class="outline">Start after the cut</button>
        </div>
        <div class="cutRow">
          <label>Look<select id="shortLook"><option value="cinema">Cinematic</option><option value="bold">Kinetic</option><option value="clean">Clean</option></select></label>
          <label>Format<select id="shortFormat"><option value="tall">9:16 · X / Shorts</option><option value="wide">16:9 · YouTube</option><option value="both">Both views</option></select></label>
        </div>
        <label class="cutCheck"><input type="checkbox" id="autoFollow"> Follow a detail with Covryn</label>
        <label class="cutCheck"><input type="checkbox" id="shortTrim"> Shorten detected speech pauses</label>
        <details><summary>Headline, branding and cutaways</summary>
          <label>Opening title<input id="shortTitle" maxlength="100" placeholder="Optional headline"></label>
          <label>Signature<input id="signature" maxlength="48" placeholder="@handle"></label>
          ${pick('cutaways','B-roll candidates','video/*,image/*',true)}
          <p>Choose one or more relevant files. Blood ranks their shots for a muted cutaway under the source audio.</p>
        </details>
      </section>
    </fieldset>
    <progress hidden id="cutProgress" max="1"></progress>
    <footer><span id="cutStatus" role="status" aria-live="polite">Choose a video, or record a new take.</span>
      <button id="recordTake">Record</button><button id="cutCancel">Close</button><button class="primary" id="shortBuild">Build timeline</button></footer>
  </div>`)
  const el=id=>modal.querySelector('#'+id)
  const v=el('cutPreview'),status=el('cutStatus'),form=el('shortForm'),results=el('cutResults')
  let busy=false,controller,screen=false,transcript,scan,playing=false,temporary,openingCut=null
  const main=()=>media.get(el('primaryAsset').value)
  const asset=id=>media.get(el(id+'Asset').value)
  const frame=id=>Math.round(el(id).valueAsNumber*FPS)
  const first=()=>frame('cutIn'),last=()=>frame('cutOut')
  const micOffset=()=>frame('micOffset')
  const say=text=>status.textContent=text
  function setRange(a,b){
    el('cutIn').value=seconds(a);el('cutOut').value=seconds(b)
    v.currentTime=a/FPS
    length()
  }
  const coverage=el('captureCoverage')
  let measuring=0
  async function checkCoverage(ranges){
    const cam=asset('cam'),mic=asset('mic')
    const inputs=[main().len,cam?.len??0,frame('camOffset'),mic?.len??0,micOffset()]
    const {code,out}=(await openDelivery()).coverage(ranges,...inputs)
    const errors=['Review the main range and source offsets.',null,
      'The camera misses the retained footage. Check its start time.',
      'The microphone misses the retained footage. Check its start time.']
    if(errors[code])throw Error(errors[code])
    const details=[]
    const describe=(name,n,lead,tail)=>{
      let line=name+' · '+seconds(n)+' s'
      if(lead)line+=' · missing first '+seconds(lead)+' s'
      if(tail)line+=' · missing last '+seconds(tail)+' s'
      details.push(line)
    }
    if(cam)describe('Camera',out[1],out[3],out[4])
    if(mic)describe('Mic',out[2],out[5],out[6])
    return {partial:code===4,text:details.join(' / ')}
  }
  async function showCoverage(){
    const token=++measuring
    coverage.hidden=!main()||(!asset('cam')&&!asset('mic'))
    if(coverage.hidden)return
    try{
      const result=await checkCoverage([[first(),last()]])
      if(token===measuring)coverage.textContent=result.text
    }catch(e){if(token===measuring)coverage.textContent=e.message}
  }
  function length(){
    const count=last()-first()
    el('cutLength').textContent=count>0?seconds(count)+' s':'Check times'
    showCoverage()
  }
  function reset(){
    scan=null
    openingCut=null
    results.replaceChildren()
    el('openCutNotice').hidden=true
  }
  function showOpeningCut(cut){
    openingCut=cut
    const box=el('openCutNotice'),text=el('openCutText')
    if(cut==null){box.hidden=true;return}
    const at=(cut/FPS).toFixed(2)
    text.textContent='The opening shot changes at '+at+' s. The first picture may not be the speaker. You can start after the cut.'
    box.hidden=false
  }
  async function checkOpening(signal){
    const a=main()
    if(!a){showOpeningCut(null);return null}
    try{
      const cut=await openingSceneCut(a,{start:first(),window:Math.round(2.5*FPS),signal})
      showOpeningCut(cut)
      return cut
    }catch(e){
      if(e.name==='AbortError')throw e
      showOpeningCut(null)
      return null
    }
  }
  function populate(chosen={}){
    for(const id of ['primaryAsset','camAsset','micAsset','cutaways']){
      const input=el(id),multi=id==='cutaways'
      const ids=chosen[id]||Array.from(input.selectedOptions,x=>x.value)
      const accepts=a=>multi?['video','image'].includes(a.kind):a.kind===(id==='micAsset'?'audio':'video')
      input.replaceChildren()
      if(!multi)input.add(new Option(id==='primaryAsset'?'Choose a video':'None',''))
      for(const a of media.values())if(accepts(a)){
        const option=new Option(a.name,a.id)
        input.add(option)
        option.selected=ids.includes(a.id)
      }
      if(!multi)input.value=ids[0]||''
    }
  }
  function tab(demo,defaults=true){
    screen=demo
    for(const b of form.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String((b.dataset.tab==='demo')===demo))
    el('captureOptions').open=demo
    if(defaults){
      el('shortFormat').value=demo?'wide':'tall'
      el('shortLook').value=demo?'clean':'cinema'
      el('theme').value=demo?'engineering':'motivation'
    }
  }
  for(const b of form.querySelectorAll('[data-tab]'))b.onclick=()=>tab(b.dataset.tab==='demo')
  function sourceChanged(){
    v.pause();reset();transcript=temporary=null
    el('cutSrt').value=''
    if(el('cutLanguage').value==='srt')el('cutLanguage').value=''
    const a=main()
    el('lastHighlights').hidden=!recent.has(a)
    el('rangeNotice').hidden=!a?.rangeAudio
    v.hidden=!a
    if(!a){showCoverage();v.removeAttribute('src');say('Choose a video, or record a new take.');return}
    v.src=a.url
    if(a.take){
      const take=[...media.values()].filter(x=>x.take===a.take&&x!==a)
      for(const id of ['cam','mic']){
        const paired=take.find(x=>x.name===(id==='cam'?'Camera':'Voice'))
        el(id+'Asset').value=paired?.id||''
        el(id+'Offset').value=paired?seconds(paired.takeOffset-a.takeOffset):0
      }
      if(a.name==='Screen')tab(true)
    }
    setRange(0,Math.min(a.len,+el('target').value*FPS))
    say(time(a.len)+' · Source preview'+(!a.audio&&!a.rangeAudio?' · No embedded sound available':''))
  }
  function progress(message,fraction){
    say(message)
    if(Number.isFinite(fraction))el('cutProgress').value=fraction
    else el('cutProgress').removeAttribute('value')
  }
  async function run(action){
    if(busy)return
    busy=true;controller=new AbortController()
    v.pause();form.disabled=true
    el('cutProgress').hidden=false
    el('cutCancel').textContent='Stop'
    el('shortBuild').disabled=el('recordTake').disabled=true
    try{await action(controller.signal)}
    catch(e){say(controller.signal.aborted?'Stopped. Your edit is unchanged.':e.message)}
    finally{
      busy=false
      form.disabled=false;el('cutProgress').hidden=true
      el('cutCancel').textContent='Close'
      el('shortBuild').disabled=el('recordTake').disabled=false
    }
  }
  function leave(){
    if(busy)controller.abort()
    else api.close()
  }
  modal.oncancel=e=>{e.preventDefault();leave()}
  modal.addEventListener('close',()=>{
    modal.oncancel=null
    controller?.abort()
    v.pause();v.removeAttribute('src');v.load()
    api.refresh()
  },{once:true})
  el('indexInterview').onclick=()=>{
    v.pause()
    interviewPanel(api,main(),el('cutSrt').files[0])
  }
  el('cutCancel').onclick=leave
  el('recordTake').onclick=()=>{api.close();setTimeout(()=>api.record(false),0)}
  el('primaryAsset').onchange=sourceChanged
  for(const id of ['primaryAsset','camAsset','micAsset','cutaways']){
    const file=el(id+'File')
    file.onchange=()=>run(async signal=>{
      const ids=[]
      for(const f of file.files){
        progress('Reading '+f.name)
        const a=await ingest(f)
        signal.throwIfAborted()
        ids.push(a.id)
      }
      file.value=''
      populate({[id]:ids})
      if(id==='primaryAsset')sourceChanged()
      else if(id==='micAsset')reset()
      showCoverage()
      say('Added locally. Review source times before building.')
    })
  }
  for(const id of ['cutIn','cutOut']){
    el(id).oninput=length
    el(id).onchange=()=>checkOpening().catch(e=>say(e.message))
  }
  for(const id of ['camAsset','micAsset','camOffset','micOffset'])el(id).oninput=showCoverage
  for(const id of ['micAsset','micOffset','cutLanguage'])el(id).onchange=reset
  el('markIn').onclick=()=>{el('cutIn').value=seconds(Math.round(v.currentTime*FPS));length();checkOpening().catch(e=>say(e.message))}
  el('markOut').onclick=()=>{el('cutOut').value=seconds(Math.round(v.currentTime*FPS));length()}
  el('audition').onclick=()=>{
    try{validate()}catch(e){say(e.message);return}
    if(!v.paused){v.pause();return}
    v.currentTime=first()/FPS;playing=true
    v.play().catch(e=>say(e.message))
  }
  v.onpause=()=>{playing=false;el('audition').textContent='Play range'}
  v.onplay=()=>el('audition').textContent='Pause'
  v.ontimeupdate=()=>{if(playing&&v.currentTime>=last()/FPS)v.pause()}
  el('cutSrt').onchange=()=>run(async signal=>{
    const f=el('cutSrt').files[0]
    if(!f)return
    if(!main())throw Error('Choose the main video first.')
    if(f.size>5000000)throw Error('Use a timed SRT below 5 MB.')
    const cues=parseSRT(await f.text(),864000).map(c=>({start:c.start,len:c.len,text:c.name}))
    signal.throwIfAborted()
    transcript=cues
    el('cutLanguage').value='srt'
    await find(signal)
  })
  function validate(){
    const a=main()
    if(!a)throw Error('Choose a main video.')
    if(![first(),last(),micOffset(),frame('camOffset')].every(Number.isSafeInteger)||first()<0||first()>=last()||last()>a.len)
      throw Error('Select valid times within '+seconds(a.len)+' seconds.')
    if(last()-first()>108000)throw Error('Select an excerpt under one hour.')
    if(a===asset('cam'))throw Error('Choose a separate webcam recording.')
  }
  async function sound(start,stop,signal){
    const a=main(),mic=asset('mic')
    if(mic)return {asset:mic,offset:micOffset()}
    if(a.audio)return {asset:a,offset:0}
    if(!a.rangeAudio||!el('useAudio').checked)return null
    if(temporary&&temporary.offset<=start&&temporary.offset+temporary.asset.len>=stop)return temporary
    if(stop-start>9000)throw Error('Select up to five minutes to read the audio locally.')
    progress('Reading selected audio in real time…',0)
    const wav=await extractAudio(a,start,stop-start,{signal,progress})
    signal.throwIfAborted()
    const clip=await ingest(wav,'Source sound · '+time(start)+'.wav',0,undefined,'audio')
    temporary={asset:clip,offset:start}
    return temporary
  }
  el('lastHighlights').onclick=()=>run(async signal=>{
    const prev=recent.get(main())
    if(!prev)return
    if(prev.language!=='srt'&&(prev.mic!==asset('mic')?.id||prev.offset!==micOffset()))
      throw Error('The microphone or its start changed. Restore the original choice or transcribe again.')
    el('cutLanguage').value=prev.language
    transcript=prev.transcript
    temporary=prev.temporary
    await find(signal,false,prev)
  })
  async function find(signal,only=false,reuse=null){
    reset()
    const a=main(),language=el('cutLanguage').value
    if(!a)throw Error('Choose the main video first.')
    if(!language)throw Error('Choose English, Tamil or a timed SRT, or build a manual range.')
    let cues,fillers=[],words=[],from=0,to=a.len
    if(reuse){
      ;({cues,fillers,words,from,to}=reuse)
    }else if(language==='srt'){
      if(!transcript)throw Error('Choose a timed SRT file for this source.')
      cues=transcript.filter(c=>c.start<a.len).map(c=>({...c,len:Math.min(c.len,a.len-c.start)}))
      const tokens=cues.filter(c=>c.text.trim().split(/\s+/u).length===1).map(c=>({start:c.start,end:end(c),text:c.text}))
      fillers=await fillerRanges(tokens,{signal,language:'ta'})
    }else{
      validate()
      from=first()
      to=only?last():Math.min(a.len,from+(a.rangeAudio&&!asset('mic')?9000:18000))
      const audio=await sound(from,to,signal)
      if(!audio)throw Error('No audio available. Add a mic or use a timed SRT.')
      const clip=mappedClip(audio.asset,from,to,audio.offset)
      clip.start+=from
      const result=await recognize([{clip,buffer:audio.asset.audio}],{language,width:28,signal,progress})
      ;({cues,fillers,words}=result)
    }
    if(!cues.length)throw Error('No timed speech found. Try another range or use a timed SRT.')
    for(const word of fillers){
      const cue=cues.find(c=>c.start<=word.start&&end(c)>=word.end)
      word.occurrence=cue?words.filter(w=>w.start>=cue.start&&w.end<=word.start&&w.text.toLowerCase()===word.text.toLowerCase()).length:0
    }
    const picks=await rankShorts(cues,+el('target').value*FPS,{theme:el('theme').value,keywords:el('keywords').value.trim()})
    signal.throwIfAborted()
    scan={cues,fillers,from,to}
    recent.set(a,{...scan,language,words,transcript,temporary,mic:asset('mic')?.id,offset:micOffset()})
    el('lastHighlights').hidden=true
    const box=document.createElement('div')
    box.className='picks'
    const choose=(i,apply=true)=>{
      const r=picks[i]
      if(apply)setRange(r.start,r.end)
      for(const [j,b] of Array.from(box.children).entries())b.setAttribute('aria-pressed',String(i===j))
      if(apply)checkOpening().catch(()=>{})
    }
    for(const [i,r] of picks.entries()){
      const b=document.createElement('button')
      b.innerHTML='<strong>'+time(r.start)+' – '+time(r.end)+'</strong><span>'+esc(r.text)+'</span>'
      b.onclick=()=>choose(i)
      box.append(b)
    }
    results.append(box)
    if(fillers.length){
      const detail=document.createElement('details')
      detail.innerHTML='<summary>Review fillers · '+fillers.length+'</summary><p>Check only the cuts you want. Word times are estimates. Click a time to listen.</p>'
      for(const [i,w] of fillers.entries()){
        const row=document.createElement('div')
        row.className='cutRow'
        row.innerHTML='<label class="cutCheck"><input type="checkbox" data-filler="'+i+'">Remove '+esc(w.text)+'</label><button>'+frameText(w.start)+' ▶</button>'
        row.querySelector('button').onclick=()=>{
          v.pause()
          const audio=asset('mic')
          if(audio){
            const start=Math.max(0,(w.start-micOffset())/FPS-.5)
            const ctx=new AudioContext(),src=ctx.createBufferSource()
            src.buffer=audio.audio;src.connect(ctx.destination)
            src.onended=()=>ctx.close()
            src.start(0,start,1.8)
            return
          }
          v.currentTime=Math.max(0,w.start/FPS-.6)
          v.play().catch(e=>say(e.message))
          setTimeout(()=>v.pause(),1800)
        }
        detail.append(row)
      }
      results.append(detail)
    }
    if(!only&&picks.length)choose(0)
    await checkOpening(signal)
    say(picks.length+(picks.length===1?' suggestion · ':' suggestions · ')+time(from)+' to '+time(to)+' · Check the context before publishing.')
  }
  el('trimOpening').onclick=()=>{
    if(openingCut==null)return
    const stop=last()
    setRange(Math.min(openingCut,stop-1),stop)
    showOpeningCut(null)
    say('Started after the opening cut. Check the first frame before building.')
  }
  el('findShorts').onclick=()=>run(find)
  el('cutLanguage').addEventListener('change',()=>{
    el('cutHint').textContent=el('cutLanguage').value==='srt'?'Load a timed SRT to search the whole recording.':
      el('cutLanguage').value?'Find highlights scans up to '+(main()?.rangeAudio?'five':'ten')+' minutes from In. First use downloads the selected pack. Build uses your chosen range.':'Choose your own in and out points. No speech pack required.'
  })
  async function build(signal){
    validate()
    const a=main(),start=first(),stop=last()
    const lang=el('cutLanguage').value
    if(lang&&(!scan||scan.from>start||scan.to<stop)){
      await find(signal,true)
      if(scan.fillers.length){say('Review filler suggestions. Press Build timeline again to apply only checked cuts.');return}
    }
    const soundSource=await sound(start,stop,signal)
    const removed=Array.from(results.querySelectorAll('[data-filler]:checked'),x=>scan.fillers[+x.dataset.filler]).filter(w=>w.start>=start&&w.end<=stop)
    const skip=[...removed]
    if(el('shortTrim').checked){
      if(!soundSource)throw Error('Pause removal needs audio.')
      const {asset:src,offset}=soundSource
      const clip=mappedClip(src,start,stop,offset)
      const buffer=src.audio,from=clip.off*1600,to=(clip.off+clip.len)*1600
      const portion={sampleRate:buffer.sampleRate,numberOfChannels:buffer.numberOfChannels,
        length:Math.min(to,buffer.length)-from,getChannelData:i=>buffer.getChannelData(i).subarray(from,to)}
      const {segments}=await detectSpeech(portion,{signal,minGap:.55,onProgress:p=>progress('Checking pauses…',p)})
      const spans=speechFrames(segments,clip.len)
      for(let i=1;i<spans.length;i++){
        const left=start+clip.start+spans[i-1][1],right=start+clip.start+spans[i][0]
        if(right-left>12&&!scan?.cues.some(c=>c.start<right&&end(c)>left))skip.push({start:left,end:right})
      }
    }
    const ranges=await approvedRanges(start,stop,skip)
    const sync=asset('cam')||asset('mic')?await checkCoverage(ranges):null
    let tracking,broll
    if(el('autoFollow').checked)tracking=await trackSource(a,{start,len:stop-start,signal,progress})
    const choices=Array.from(el('cutaways').selectedOptions,o=>o.value).filter(id=>id!==a.id&&id!==asset('cam')?.id)
    if(choices.length){
      const candidates=await analyzeSources(choices,{signal,progress,mode:1})
      for(const item of candidates)for(const window of item.windows){
        if(!broll||window.score>broll.window.score)broll={asset:media.get(item.id),window}
      }
    }
    signal.throwIfAborted()
    const cut=await checkOpening(signal)
    const mic=soundSource&&soundSource.asset!==a?soundSource.asset:null
    const next=buildShort({main:a,cam:asset('cam'),mic,camOffset:frame('camOffset'),micOffset:soundSource?.offset||0,
      first:start,last:stop,ranges,tracking,cues:scan?.cues,removed,broll,
      format:el('shortFormat').value,theme:el('theme').value,look:el('shortLook').value,
      keywords:el('keywords').value.trim(),headline:el('shortTitle').value.trim(),brand:el('signature').value.trim(),corner:el('camSide').value,screen})
    if(mic===temporary?.asset){delete next.shortSource.mic;next.shortSource.micOffset=0}
    api.applyDraft(next)
    const notes=[]
    if(sync?.partial)notes.push(sync.text)
    if(cut!=null)notes.push('The opening shot changes at '+(cut/FPS).toFixed(2)+' s. Check the first frame; the speaker may appear after that cut.')
    if(notes.length)api.notify(notes.join(' '))
  }
  el('shortBuild').onclick=()=>run(build)
  const initial=saved.src||[...media.values()].find(a=>a.take&&a.name==='Screen'&&a.take===media.get(selected?.src)?.take)?.id||
    (selected?.kind==='video'?selected.src:[...media.values()].find(a=>a.kind==='video')?.id)
  populate({primaryAsset:[initial]})
  sourceChanged()
  if(saved.src&&main()){
    tab(saved.screen,false)
    for(const [id,value] of Object.entries({camAsset:saved.cam,micAsset:saved.mic,camOffset:seconds(saved.camOffset),
      micOffset:seconds(saved.micOffset),shortFormat:saved.format,shortLook:saved.look,theme:saved.theme,keywords:saved.keywords,
      shortTitle:saved.headline,signature:saved.brand,camSide:saved.corner}))if(value!=null)el(id).value=value
    setRange(saved.first,saved.last)
    say(recent.has(main())?'Previous range restored. Reuse suggestions to make another short.':'Source range restored. Reload subtitles or transcribe for a fresh cut.')
  }
}
