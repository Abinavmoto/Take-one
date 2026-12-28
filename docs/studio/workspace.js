import {active,all,clamp,cutRanges,duration,frameText,source,subtitles} from './edit.js'
import {media,sourceImage} from './media.js'
import {icon} from './icons.js'
const $=id=>document.getElementById(id)
const titles={media:'Media pool',cut:'Source',edit:'Media',effects:'Effects',color:'Color',audio:'Audio',deliver:'Deliver'}
const action=(id,name,symbol)=>'<button class="toolAction" id="'+id+'">'+icon(symbol)+name+'</button>'
const grade=['brightness','contrast','saturation']
const canGrade=c=>['model','video','image'].includes(c?.kind)
const buttons=()=>document.querySelectorAll('#pages [data-page]')
const choose=(p,f,c)=>c?.src&&active(c,f)&&canGrade(c)?c:
  p.tracks.find(t=>!t.hidden&&t.type==='picture'&&t.clips.some(c=>active(c,f)))?.clips.find(c=>active(c,f))
export function workspace(api,{panels,render,draw,queue,copy}){
  const tools=$('workspaceTools'),small=$('smallPages')
  let page='edit',comparison=null,lastFrame=-1
  function set(next){
    if(!titles[next])return
    page=next;comparison=null
    document.body.dataset.page=page
    for(const b of buttons())b.setAttribute('aria-pressed',String(b.dataset.page===page))
    small.value=['effects','color','audio','deliver'].includes(page)?page:''
    panels(page);render();draw()
  }
  for(const b of buttons())b.onclick=()=>set(b.dataset.page)
  small.onchange=()=>set(small.value)
  function refresh(){
    const {p,selected:c,esc}=api
    const previous=tools.dataset.page===page?tools.scrollTop:0
    tools.dataset.page=page
    $('binLabel').textContent=titles[page]
    $('inspectorLabel').textContent=page==='audio'?'Track mixer':'Inspector'
    const standard=['media','edit'].includes(page)
    tools.hidden=standard
    document.querySelector('.library-body').hidden=!standard
    if(standard){tools.replaceChildren();return}
    const bind=(id,fn,disabled=false)=>{const b=$(id);b.disabled=disabled;b.onclick=fn}
    const trigger=id=>()=>$(id).click()
    if(page==='cut'){
      const total=duration(p),range=p.editRange||[0,total]
      const first=clamp(range[0],0,total-1),last=clamp(range[1],first+1,total)
      const cues=all(p).filter(c=>c.kind==='text'&&!c.motion).sort((a,b)=>a.start-b.start)
      tools.innerHTML=`<canvas id="rawFrame" width="480" height="270" aria-label="Original source frame"></canvas>
        <div class="sourceLine"><span id="sourceLabel"></span><code id="sourceTime"></code></div>
        ${action('findCuts','Find interview clips','film')}${action('quickCut','Make a short','cut')}
        <h4>Timeline range</h4>
        <div class="marks"><button id="markIn" title="Mark in (I)">In <code>${frameText(first)}</code></button>
        <button id="markOut" title="Mark out through current frame (O)">Out <code>${frameText(last)}</code></button></div>
        <div class="marks"><button id="keepMarks">Keep range</button><button id="clearMarks">Clear</button></div>
        <p class="tip">Keep the marked frames on all tracks. Undo restores the full edit.</p>
        <h4>Captions <span class="push">${cues.length}</span></h4><div id="cueList"></div>`
      bind('findCuts',trigger('interviewsButton'));bind('quickCut',trigger('shorts'))
      const mark=inside=>api.commit(()=>{
        p.editRange=inside?[api.f,api.f<last?last:total]:[api.f>=first?first:0,api.f+1]
      })
      bind('markIn',()=>mark(true));bind('markOut',()=>mark(false))
      bind('clearMarks',()=>api.commit(()=>delete p.editRange),!p.editRange)
      bind('keepMarks',()=>{api.commit(()=>{cutRanges(p,[[first,last]]);delete p.editRange});api.seek(0)},first===0&&last===total)
      if(!cues.length)$('cueList').innerHTML=action('cutTranscribe','Transcribe','cc')
      if(!cues.length)bind('cutTranscribe',trigger('transcribe'))
      for(const cue of cues){
        const b=document.createElement('button')
        b.innerHTML='<code>'+frameText(cue.start)+'</code><span>'+esc(cue.name)+'</span>'
        b.onclick=()=>{api.seek(cue.start);api.select(cue.id)}
        $('cueList').append(b)
      }
    }
    if(page==='effects'){
      tools.innerHTML=`<h4>Add to timeline</h4>${action('fxMotion','Motion graphics','spark')}${action('fxDesign','3D design','wide')}${action('fxText','Title or caption','cc')}
        <h4>Selection</h4><p class="clipName">${esc(c?.name||'Select a clip')}</p>
        ${action('fxTracking','Track subject','guides')}${action('fxKey','Toggle keyframe','tag')}
        <p class="tip">Tracking follows a visual detail in a video. Use the Inspector to adjust transforms and framing.</p>`
      bind('fxMotion',trigger('graphics'));bind('fxDesign',trigger('design'));bind('fxText',trigger('text'))
      bind('fxTracking',trigger('trackAction'),c?.kind!=='video')
      bind('fxKey',trigger('key'),!c||c.kind==='audio')
    }
    if(page==='color'){
      const enabled=canGrade(c)
      if(c?.id!==comparison)comparison=null
      tools.innerHTML=`<h4>Program · RGB</h4><canvas id="histogram" width="384" height="168" aria-label="RGB histogram of the program"></canvas>
        <div class="sourceLine"><small>Shadows</small><small>Highlights</small></div>
        <h4>Primary correction</h4><p class="clipName">${enabled?esc(c.name):'Select a picture clip in the timeline.'}</p>
        ${action('compareGrade','Bypass preview','eye')}${action('resetGrade','Reset color','reset')}
        <p class="tip">Bypass previews the selected clip without color adjustments. Export always uses its saved grade.</p>`
      $('compareGrade').setAttribute('aria-pressed',String(!!comparison))
      bind('compareGrade',()=>{comparison=comparison?null:c.id;$('compareGrade').setAttribute('aria-pressed',String(!!comparison));draw()},!enabled)
      bind('resetGrade',()=>{comparison=null;api.commit(()=>grade.forEach(k=>c[k]=1))},!enabled)
      const control=$('properties').querySelector('[data-prop=brightness]')
      if(control)$('properties').scrollTop=control.closest('.group').offsetTop-$('properties').offsetTop
    }
    if(page==='audio'){
      tools.innerHTML=`<h4>Dialogue</h4>${action('editSilence','Edit pauses','cut')}${action('writeCaptions','Transcribe','cc')}${action('speakScript','Generate voice-over','wave')}${action('voiceTrack','Record voice-over','wave')}
        <h4>Clip level</h4>${action('audioSelection','Edit selected clip','sliders')}
        <p class="tip">Adjust track levels in the mixer. Use the clip Inspector for individual volume and the timeline to align recordings.</p>`
      bind('editSilence',trigger('assist'));bind('writeCaptions',trigger('transcribe'))
      bind('speakScript',trigger('tts'));bind('voiceTrack',()=>api.record(true));bind('audioSelection',()=>{set('edit');$('inspector').hidden=false;$('properties').querySelector('[data-prop=volume]')?.focus()})
    }
    if(page==='deliver'){
      tools.innerHTML=`<h4>Current timeline</h4><p class="clipName">${esc(p.name)}</p>
        <div class="sourceLine"><code>${frameText(duration(p))}</code><span>${p.tall?'9:16':'16:9'} · 30 fps</span></div>
        ${action('makeMP4','Export MP4','export')}${action('saveText','Download SRT','cc')}${action('saveFrame','Save frame','wide')}
        <h4>Interview drafts</h4>${action('batchCuts','Drafts & export','film')}${action('copyCut','Save a copy','duplicate')}
        <p class="tip">Use the same folder to resume a batch. Studio verifies completed files before skipping them.</p>`
      bind('makeMP4',trigger('export'),!all(p).length)
      bind('batchCuts',queue);bind('copyCut',copy)
      bind('saveText',()=>{$('file').click();$('srt').click()},!subtitles(p))
      bind('saveFrame',()=>{$('file').click();$('still').click()})
    }
    tools.scrollTop=previous
  }
  function paint(screen,playing){
    const {selected,p,f}=api
    if(page==='effects'&&$('fxKey'))$('fxKey').disabled=!selected||selected.kind==='audio'||!active(selected,f)
    if(page==='cut'&&$('rawFrame')){
      const c=choose(p,f,selected),img=c&&sourceImage(c)
      $('sourceLabel').textContent=c?.src?media.get(c.src)?.name||'Relink file':'Generated'
      $('sourceTime').textContent=c?frameText(source(c,f)):'—'
      const ctx=$('rawFrame').getContext('2d')
      ctx.fillStyle='#08080c';ctx.fillRect(0,0,480,270)
      const picture=img||(!c?.src?screen:null)
      if(picture){
        const w=picture.videoWidth||picture.width,h=picture.videoHeight||picture.height
        const k=Math.min(480/w,270/h)
        if(w&&h)ctx.drawImage(picture,(480-w*k)/2,(270-h*k)/2,w*k,h*k)
      }
    }
    if(page==='color'&&$('histogram')&&(!playing||Math.abs(f-lastFrame)>=4)){
      lastFrame=f;histogram(screen,$('histogram'))
    }
  }
  return {set,refresh,paint,get name(){return page},get bypassColor(){return comparison}}
}

const sample=document.createElement('canvas')
sample.width=160;sample.height=90
const pixels=sample.getContext('2d',{willReadFrequently:true})
function histogram(screen,target){
  pixels.drawImage(screen,0,0,160,90)
  const data=pixels.getImageData(0,0,160,90).data
  const ctx=target.getContext('2d')
  ctx.clearRect(0,0,384,168)
  ctx.strokeStyle='#37383f';ctx.lineWidth=1
  for(let x=0;x<=384;x+=96){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,168);ctx.stroke()}
  ctx.globalCompositeOperation='screen'
  for(const [ch,color] of ['#fe5355','#71edba','#5fa4ff'].entries()){
    const bins=new Uint16Array(128)
    for(let i=ch;i<data.length;i+=4)bins[data[i]>>1]++
    ctx.fillStyle=color
    for(let x=0;x<128;x++)ctx.fillRect(x*3,168,3,-Math.min(164,Math.sqrt(bins[x])*5))
  }
  ctx.globalCompositeOperation='source-over'
}
