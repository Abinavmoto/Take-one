import {trackPanel} from './track-panel.js'
import {motionPanel} from './motion.js'
import {all,make,evaluated,animatable,source,end,keyframe,active,clamp,FPS,frameText,fit,groupMembers,copyToOtherView,syncSourceRanges} from './edit.js'
import {media,ingest,modelParams,modelBackdrop} from './media.js'
import {modelParts,locatePart,pickPart} from './model.js'
import {replacementPlan} from './sync.js'
import {canUseAudio} from './clip-audio.js'
import {clipFit} from './inset.js'
import {fitModelClip,remapOverlays} from './framing.js'
import {meshFor} from './solid.js'
function clipMesh(c){
  try{
    if(c?.design)return meshFor(c.design)
    return media.get(c?.src)?.mesh||null
  }catch{return media.get(c?.src)?.mesh||null}
}
const root=document.getElementById('properties')
const partLabel=name=>name.replace(/_\d+$/,'').replace(/_/g,' ').trim()||name
const fastener=name=>/screw|bolt|nut|washer|fastener/i.test(name)
const groupKey=name=>name.replace(/_\d+$/,'')
let lastPart,lastPoint,partQuery='',hideFasteners=true
// A design needs the model engine. Without it the clip has no part list.
const partsOf=c=>{try{return modelParts(modelParams(c))}catch{return []}}
function projectParts(p){
  const names=new Set()
  for(const c of all(p))if(c.kind==='model')for(const n of partsOf(c))names.add(n)
  return [...names]
}
function partChoices(parts,selected){
  const q=partQuery.trim().toLowerCase()
  return parts.filter(n=>{
    if(n===selected)return true
    const text=(n+' '+partLabel(n)).toLowerCase()
    if(q)return text.includes(q)
    return !(hideFasteners&&fastener(n))
  })
}
function partOptions(parts,selected,esc){
  const shown=partChoices(parts,selected),groups=new Map()
  for(const n of shown){
    const key=groupKey(n)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(n)
  }
  return [...groups].map(([key,names])=>{
    const opts=names.map(n=>`<option value="${esc(n)}" ${n===selected?'selected':''}>${esc(n)}</option>`).join('')
    return names.length>1?`<optgroup label="${esc(partLabel(key))} (${names.length})">${opts}</optgroup>`:opts
  }).join('')
}
function anchorHidden(api,model,part,point){
  if(!model||!part||!active(model,api.f))return false
  const screen=document.getElementById('screen'),q=evaluated(model,api.f)
  const at=locatePart(screen.width,screen.height,source(model,api.f)/FPS,modelParams(q),part,point)
  return !!at?.hidden
}
function modelForPart(api,part){
  return all(api.p).find(c=>c.kind==='model'&&active(c,api.f)&&partsOf(c).includes(part))
    ||all(api.p).find(c=>c.kind==='model'&&partsOf(c).includes(part))
}
function paintAnchorStatus(api){
  const note=root.querySelector('#anchorStatus')
  if(!note)return
  const c=api.selected
  let hidden=false
  if(c?.motion?.part)hidden=anchorHidden(api,modelForPart(api,c.motion.part),c.motion.part,c.motion.at)
  else if(c?.kind==='model'){
    const part=root.querySelector('#calloutPart')?.value||lastPart
    hidden=anchorHidden(api,c,part,lastPoint)
  }
  note.hidden=!hidden
  note.textContent=hidden?'anchor hidden behind the model at this angle':''
}
// One click on the preview, mapped back through the clip transform.
// A click anywhere else cancels with false.
function pickOnPreview(api,c,done){
  const screen=document.getElementById('screen'),host=screen.parentElement
  api.pause();screen.style.cursor='crosshair'
  const down=e=>{
    host.removeEventListener('pointerdown',down,true);screen.style.cursor=''
    if(e.target!==screen)return done(false)
    e.stopPropagation();e.preventDefault()
    const r=screen.getBoundingClientRect(),w=screen.width,h=screen.height,q=evaluated(c,api.f)
    const x=((e.clientX-r.left)/r.width*w-w*(.5+q.x/100))/q.scale+w/2
    const y=((e.clientY-r.top)/r.height*h-h*(.5+q.y/100))/q.scale+h/2
    done(active(c,api.f)?pickPart(w,h,source(c,api.f)/FPS,modelParams(q),x,y):null)
  }
  host.addEventListener('pointerdown',down,true)
}
export function inspect(api){
  const {selected:c,esc,commit,notify}=api
  if(!c){
    root.innerHTML='<div class="group"><h3>No clip selected</h3><p class="tip">Choose a clip in the timeline to edit its timing, motion and appearance.</p></div>'
    return
  }
  const q=evaluated(c,api.f),a=media.get(c.src)
  const field=(name,k,min,max,step=1)=>`<label class="row"><span>${name}</span><input data-prop="${k}" type="range" min="${min}" max="${max}" step="${step}" value="${q[k]}"><output></output></label>`
  const tint='<label class="row"><span>Accent</span><input data-prop="color" type="color" value="'+c.color+'"></label>'
  let html=`<div class="group"><h4>${c.kind==='model'?'3D scene':c.kind}<span class="push mono">${frameText(c.start)}</span></h4>
    ${c.kind==='text'?`<textarea data-prop="name" aria-label="Caption" maxlength="600">${esc(c.name)}</textarea>`:`<h3>${esc(c.name)}</h3>`}
    <label class="row"><span>Length (s)</span><input id="length" type="number" min=".03" step=".01" value="${+(c.len/FPS).toFixed(2)}"></label></div>`
  if(c.group)html+='<div class="group"><h4>Grouped · '+groupMembers(api.p,c).length+' clips</h4><p class="tip">Move, split or delete together. Trim this clip separately.</p></div>'
  if(c.kind==='video')html+='<div class="group"><button id="trackAction">'+(c.tracking?'Review tracking':'Track subject')+'</button><p class="tip">Covryn · Follow a detail or split at scene changes.</p><label class="row"><span>Layout</span><select id="insetMode"><option value="">Full frame</option><option value="left">Camera left</option><option value="right">Camera right</option></select></label></div>'
  if(c.motion)html+='<div class="group"><button id="editMotion">Edit motion graphic</button></div>'
  if(c.kind==='text'&&(!c.motion||c.motion.kind==='title'))html+=`<div class="group"><label class="row"><span>Highlight words</span><input type="text" data-prop="highlight" value="${esc(c.highlight)}"></label>${tint}${field('Type size','size',20,150)}</div>`
  const colored=!c.design&&!!a?.mesh?.materials
  if(c.kind==='model')html+=`<div class="group"><h4>${c.design?'Assembly':a?'Mesh':'Mechanism'}</h4>${c.design?'<button id="designAction">Edit 3D design</button>':''}
    ${field('Orbit °','orbit',-180,180)}${field('Tilt °','tilt',-70,70)}${field('Zoom','zoom',.5,2,.01)}
    <div class="row"><button id="fitFrame" title="Frame the model in the current aspect with padding">Fit to frame</button></div>
    <p class="tip">Fit scales every zoom key by the same amount so a push-in stays a push-in. Orbit and tilt keys stay as they are.</p>
    ${a?'':field('Explode','explode',0,1,.01)}
    ${field(c.design?'Orbit / s':'Turns / s','speed',-2,2,.01)}${field('Phase °','rotation',0,360)}
    ${colored?`<label class="row"><span>Colors</span><select id="paint"><option value="">Original materials</option><option value="accent" ${c.paint==='accent'?'selected':''}>Accent color</option></select></label>`:''}
    ${c.design||colored&&c.paint!=='accent'?'':tint}
    <label class="row"><span>Background</span><select data-prop="backdrop"><option value="none">Transparent</option><option value="studio" ${modelBackdrop(c)?'selected':''}>Studio · full frame</option></select></label>
    ${a||c.design?'':`<details><summary>Dimensions</summary>${field('Crank mm','radius',20,50)}${field('Rod mm','rod',100,170)}</details>`}</div>`
  const parts=c.kind==='model'?partsOf(c):[]
  if(c.kind==='model'&&(a||c.design))html+=`<div class="group"><h4>Part callouts<span class="push">${parts.length} parts</span></h4>${parts.length?`
    <label class="row"><span>Find</span><input id="calloutSearch" type="search" maxlength="80" placeholder="Search parts" value="${esc(partQuery)}"></label>
    <label class="row check"><input id="hideFasteners" type="checkbox" ${hideFasteners?'checked':''}><span>Hide fasteners</span></label>
    <label class="row"><span>Part</span><select id="calloutPart">${partOptions(parts,parts.includes(lastPart)?lastPart:parts[0],esc)}</select></label>
    <label class="row"><span>Label</span><input id="calloutText" type="text" maxlength="80"></label>
    <div class="row"><button id="pickPart">Pick on preview</button><button id="addCallout" class="primary">Add callout</button></div>
    <p class="tip" id="anchorStatus" hidden></p>
    <p class="tip">The label follows its part through orbit and keyframes. Trim or move it on the Motion track. Search, hide screws and other fasteners, or pick a part on the preview.</p>`:
    '<p class="tip">This model has no named parts. Export the OBJ with object or group names, or the glTF with node names, to add callouts.</p>'}</div>`
  if(c.motion?.part){
    const m=c.motion,names=projectParts(api.p)
    if(!names.includes(m.part))names.unshift(m.part)
    html+=`<div class="group"><h4>3D anchor</h4>
    <label class="row"><span>Part</span><select id="anchorPart">${partOptions(names,m.part,esc)}</select></label>
    <label class="row"><span>Placement</span><select id="place"><option value="auto">Auto · away from model</option><option value="fixed" ${m.place==='fixed'?'selected':''}>Fixed offset</option></select></label>
    <label class="row"><span>Label X %</span><input id="labelX" type="number" min="-60" max="60" step="1" value="${Math.round((m.labelX??.16)*100)}"></label>
    <label class="row"><span>Label Y %</span><input id="labelY" type="number" min="-60" max="60" step="1" value="${Math.round((m.labelY??-.14)*100)}"></label>
    <label class="row"><span>Fade when hidden</span><input id="occlude" type="checkbox" ${m.occlude!==false?'checked':''}></label>
    <p class="tip" id="anchorStatus" hidden></p>
    <p class="tip">Anchored at ${m.at?'the point you picked':'the centre of the part'}. The offset sets the label distance. Auto turns it away from the model as the camera moves. If other parts cover the anchor, the callout stays visible and this panel says so.</p></div>`
  }
  if(c.kind!=='audio'){
    html+=`<div class="group"><h4>Animation <span class="push" id="keyCount"></span></h4>
    <button id="key"></button>
    <div class="row"><button id="before" title="Previous keyframe">‹ Prev</button><button id="clearKeys">Clear</button><button id="after" title="Next keyframe">Next ›</button></div>
    <p class="tip">After the first keyframe, moving a slider for position, size, opacity or camera adds a key at the playhead.</p></div>
    <div class="group"><h4>Transform · ${api.p.tall?'9:16':'16:9'}</h4>
    <div class="row"><span>Layout & keys</span><button id="copyView" title="Copy this clip’s framing and animation keys to the other layout">Copy to ${api.p.tall?'16:9':'9:16'}</button></div>
    ${['video','image'].includes(c.kind)?`<label class="row"><span>Framing</span><select data-prop="fit"><option value="contain">Fit</option><option value="cover" ${clipFit(c)==='cover'?'selected':''}>Fill</option></select></label>`:''}
    ${c.kind==='text'?'':field('Scale','scale',.05,4,.01)}
    ${field('X %','x',-100,100,.1)}${field('Y %','y',-100,100,.1)}
    ${c.kind==='text'?'<div class="row"><button id="safePlace" title="Move this overlay into the title-safe area">Keep in safe area</button></div>':''}
    ${field('Opacity','opacity',0,1,.01)}${field('Fade (fr)','fade',0,Math.min(90,Math.floor(c.len/2)))}</div>`
    if(c.kind!=='text')html+=`<div class="group"><h4>Color</h4>${field('Brightness','brightness',0,2,.01)}${field('Contrast','contrast',0,2,.01)}${field('Saturation','saturation',0,2,.01)}</div>`
  }
  if(canUseAudio(api.p,c))html+=`<div class="group"><h4>Audio</h4>${field('Volume','volume',0,2,.01)}</div>`
  if(c.sync){
    const ms=s=>Math.round(s*1000)+' ms'
    const gap=c.sync.missing+Math.max(0,c.sync.tail)
    html+=`<div class="group"><h4>Capture sync</h4><div class="row">Sample rate<code>${c.sync.sampleRate} Hz</code></div>
    <div class="row">Start offset<code>${ms(c.sync.offset)}</code></div>
    <div class="row">Missing sound<code>${ms(gap)}</code></div>
    <p class="tip">${esc(c.sync.clock)}${gap>.01?'. Missing samples were replaced with silence. Listen before export. Try Reduce video load when recording again.':''}</p></div>`
  }
  if(c.kind==='audio'&&a?.audio&&(c.sync||c.voiceReplacement)){
    html+='<div class="group">'+(c.voiceReplacement?'<h4>Voice source</h4><p class="tip">'+esc(a.name)+'</p>':'')+
      '<button id="replaceVoice">Replace voice from WAV</button><input type="file" id="voiceFile" accept=".wav,audio/wav,audio/x-wav" hidden>'+
      '<p class="tip">Choose a '+(a.audio.numberOfChannels===1?'mono':'stereo')+' PCM WAV starting at the original take start. Include the full recording. Every split of this source keeps its timing and volume.</p></div>'
  }
  const scroll=c.id===root.dataset.id?root.scrollTop:0
  root.dataset.id=c.id
  root.innerHTML=html
  root.scrollTop=scroll
  const replace=root.querySelector('#replaceVoice')
  if(replace){
    const input=root.querySelector('#voiceFile')
    replace.onclick=()=>{api.pause();input.click()}
    input.onchange=async()=>{
      const file=input.files[0]
      if(!file)return
      const project=api.p
      let fresh
      input.value='';replace.disabled=true;replace.textContent='Checking WAV…'
      try{
        const plan=await replacementPlan(file,a.audio)
        fresh=await ingest(file,file.name,0,undefined,'audio')
        if(!replace.isConnected||api.p!==project||media.get(c.src)!==a)
          throw Error('The selected recording changed. Choose the WAV again.')
        const pieces=plan(fresh.audio,all(project),a.id)
        Object.assign(fresh,{take:a.take,takeOffset:a.takeOffset})
        commit(()=>{
          for(const piece of pieces){
            piece.src=fresh.id
            piece.voiceReplacement=true
            delete piece.sync
          }
        })
        notify('Replaced voice in '+pieces.length+' clip'+(pieces.length===1?'':'s')+'. Check sync before export. Undo restores the recording.')
      }catch(error){
        if(fresh)media.delete(fresh.id)
        notify(error.message)
      }finally{
        replace.disabled=false;replace.textContent='Replace voice from WAV'
      }
    }
  }
  if(c.kind==='video'){
    root.querySelector('#trackAction').onclick=()=>trackPanel(api)
    const layout=root.querySelector('#insetMode')
    layout.value=c.inset||''
    layout.onchange=()=>commit(()=>c.inset=layout.value)
  }
  if(c.motion)root.querySelector('#editMotion').onclick=()=>motionPanel(api,true)
  const paint=root.querySelector('#paint')
  if(paint)paint.onchange=()=>commit(()=>{if(paint.value)c.paint=paint.value;else delete c.paint})
  const partSelect=root.querySelector('#calloutPart')
  if(partSelect){
    const text=root.querySelector('#calloutText')
    const search=root.querySelector('#calloutSearch')
    const hide=root.querySelector('#hideFasteners')
    const refreshParts=selected=>{
      const keep=selected||partSelect.value||lastPart
      partSelect.innerHTML=partOptions(parts,parts.includes(keep)?keep:parts[0],esc)
      if(parts.includes(keep))partSelect.value=keep
    }
    const choose=(name,point=null)=>{
      if(!parts.includes(name))return
      lastPart=name;lastPoint=point
      refreshParts(name)
      partSelect.value=name
      text.value=partLabel(name)
      paintAnchorStatus(api)
    }
    if(parts.includes(lastPart))choose(lastPart,lastPoint)
    else choose(partSelect.value||parts[0])
    partSelect.onchange=()=>choose(partSelect.value)
    search.oninput=()=>{
      partQuery=search.value
      const q=partQuery.trim().toLowerCase()
      const match=q&&parts.find(n=>(n+' '+partLabel(n)).toLowerCase().includes(q))
      if(match&&!(partSelect.value+' '+partLabel(partSelect.value)).toLowerCase().includes(q))choose(match)
      else refreshParts(partSelect.value)
      paintAnchorStatus(api)
    }
    hide.onchange=()=>{hideFasteners=hide.checked;refreshParts(partSelect.value);paintAnchorStatus(api)}
    root.querySelector('#pickPart').onclick=e=>{
      e.target.textContent='Click a part…'
      pickOnPreview(api,c,hit=>{
        if(e.target.isConnected)e.target.textContent='Pick on preview'
        if(hit===false)return
        if(!hit){notify('No named part there. Click on the model.');return}
        if(partSelect.isConnected)choose(hit.name,hit.point)
        notify('Picked '+hit.name+'. The callout anchors where you clicked.')
      })
    }
    root.querySelector('#addCallout').onclick=()=>{
      if(!active(c,api.f)){notify('Move the playhead over this 3D clip first.');return}
      const name=partSelect.value,point=lastPoint,q=evaluated(c,api.f),screen=document.getElementById('screen')
      const w=screen.width,h=screen.height,at=locatePart(w,h,source(c,api.f)/FPS,modelParams(q),name,point)
      const x=at?.5+q.x/100+(at.x/w-.5)*q.scale:.5,y=at?.5+q.y/100+(at.y/h-.5)*q.scale:.5
      const len=4*FPS
      const callout=make('text',text.value.trim()||partLabel(name),api.f,len,{color:'#ff4359',size:38,
        motion:{kind:'arrow',span:len,part:name,...point&&{at:point},targetX:x,targetY:y,labelX:x>.5?.14:-.14,labelY:y>.42?-.13:.13,occlude:true}})
      commit(()=>api.put(callout,'Motion'))
      api.select(c.id)
      notify(at?.hidden?'Added a callout for '+name+'. The anchor is hidden behind the model at this angle.':'Added a callout for '+name+' on the Motion track.')
    }
  }
  const anchorPart=root.querySelector('#anchorPart')
  if(anchorPart){
    anchorPart.onchange=()=>commit(()=>{c.motion.part=anchorPart.value;delete c.motion.at})
    root.querySelector('#occlude').onchange=e=>commit(()=>c.motion.occlude=e.target.checked)
    root.querySelector('#place').onchange=e=>commit(()=>c.motion.place=e.target.value)
    for(const key of ['labelX','labelY']){
      const el=root.querySelector('#'+key)
      let first=true
      el.oninput=()=>{
        const v=el.valueAsNumber
        if(!Number.isFinite(v))return
        if(first){api.pause();api.snapshot();first=false}
        c.motion[key]=clamp(v,-60,60)/100
        api.redraw()
      }
      el.onchange=()=>{first=true}
    }
  }
  if(c.design)root.querySelector('#designAction').onclick=()=>api.editDesign()
  const fitFrame=root.querySelector('#fitFrame')
  if(fitFrame)fitFrame.onclick=()=>{
    commit(()=>{
      fitModelClip(c,clipMesh(c),{tall:!!api.p.tall})
      remapOverlays(api.p,{fromTall:!!api.p.tall,meshOf:clipMesh})
    })
    notify('Framed the model in the current view.')
  }
  const safePlace=root.querySelector('#safePlace')
  if(safePlace)safePlace.onclick=()=>{
    commit(()=>remapOverlays(api.p,{fromTall:!!api.p.tall,meshOf:clipMesh}))
    notify('Moved titles and callouts into the safe area.')
  }
  root.querySelector('#length').onchange=e=>{
    const len=Math.round(e.target.valueAsNumber*FPS)
    if(!Number.isFinite(len)||!fit(api.lane,{...c,len})){
      notify('Length exceeds source or overlaps another clip.');e.target.value=+(c.len/FPS).toFixed(2);return
    }
    commit(()=>{c.len=len;syncSourceRanges(api.p)})
  }
  for(const el of root.querySelectorAll('[data-prop]')){
    let first=true
    el.oninput=()=>{
      const k=el.dataset.prop,v=el.type==='range'?el.valueAsNumber:el.value
      if(first){api.pause();api.snapshot();first=false}
      if(animatable.includes(k)&&c.keys.length)keyframe(c,api.f,{[k]:v})
      else c[k]=v
      api.redraw()
    }
    el.onchange=()=>{first=true;api.timeline()}
  }
  if(c.kind!=='audio'){
    root.querySelector('#copyView').onclick=()=>{
      commit(()=>copyToOtherView(api.p,c))
      notify('Framing and animation copied to '+(api.p.tall?'16:9':'9:16')+'.')
    }
    const frame=k=>k.at-c.off+c.start
    const visible=()=>c.keys.filter(k=>active(c,frame(k)))
    root.querySelector('#before').onclick=()=>api.seek(frame(visible().filter(k=>frame(k)<api.f).at(-1)))
    root.querySelector('#after').onclick=()=>api.seek(frame(visible().find(k=>frame(k)>api.f)))
    root.querySelector('#key').onclick=()=>commit(()=>{
      const i=c.keys.findIndex(k=>frame(k)===api.f)
      if(i===-1)keyframe(c,api.f)
      else c.keys.splice(i,1)
    })
    root.querySelector('#clearKeys').onclick=()=>commit(()=>Object.assign(c,evaluated(c,api.f),{keys:[]}))
  }
  paintAnchorStatus(api)
  sync(api)
}
export function sync(api){
  const c=api.selected
  if(!c||root.dataset.id!==c.id)return
  const at=source(c,clamp(api.f,c.start,end(c)-1)),q=evaluated(c,api.f)
  for(const input of root.querySelectorAll('[type=range]')){
    if(input!==document.activeElement||!input.matches(':active'))input.value=q[input.dataset.prop]
    input.nextSibling.textContent=input.value
  }
  paintAnchorStatus(api)
  if(c.kind!=='audio'){
    const keys=c.keys.filter(k=>k.at>=c.off&&k.at<c.off+c.len)
    const key=root.querySelector('#key')
    key.textContent=keys.some(k=>k.at===at)?'◆  Remove keyframe':'◇  Add keyframe'
    key.disabled=!active(c,api.f)
    root.querySelector('#before').disabled=!keys.some(k=>k.at<source(c,api.f))
    root.querySelector('#after').disabled=!keys.some(k=>k.at>source(c,api.f))
    root.querySelector('#clearKeys').disabled=!c.keys.length
    root.querySelector('#keyCount').textContent=keys.length+' keys'
  }
}
