import {modelDefaults,make,clamp,evaluated,keyframe,active,source,FPS} from './edit.js'
import {renderModel,setDesignResolver} from './model.js'
import {openSolids,meshFor,objText,part,preset,types} from './solid.js'

export async function enableDesign(){
  await openSolids()
  setDesignResolver(meshFor)
}
const clone=structuredClone
const rgbOptions=['#ed5032','#b3c4d4','#697e95','#ce934d','#292f39','#328899']
const label={spread:'Explode Z · mm',spin:'Spin · turns/s',r:'Radius',depth:'Length',bore:'Bore radius',width:'Width',height:'Height',turns:'Turns',wire:'Wire radius',bevel:'Chamfer',teeth:'Teeth',tooth:'Tooth height',copies:'Copies',pitch:'Array radius',metal:'Metallic'}
const limits={spread:[-1000,1000,.1],spin:[-2,2,.01],r:[.1,1000],bore:[0,999],width:[.1,2000],height:[.1,2000],depth:[.1,2000],teeth:[4,128,1],tooth:[.1,100],turns:[1,32,1],wire:[.1,100],bevel:[0,100],copies:[1,48,1],pitch:[0,1000],metal:[0,1,.01]}
const dimensions={box:['width','height','depth'],tube:['r','bore','depth','bevel'],cylinder:['r','depth','bevel'],gear:['r','bore','depth','bevel','teeth','tooth'],spring:['r','turns','depth','wire'],prism:['depth'],lathe:[]}
function camera(q){
  return {orbit:q?.orbit??-29,tilt:q?.tilt??16,zoom:q?.zoom??1.13}
}
function clampCamera(t){
  t.orbit=(t.orbit+540)%360-180;t.tilt=clamp(t.tilt,-70,70);t.zoom=clamp(t.zoom,.5,2)
}
function sketchFrame(canvas,points,positive){
  const xs=points.map(v=>v[0]),ys=points.map(v=>v[1])
  const a=positive?0:Math.min(...xs,0),b=Math.max(...xs,0),c=Math.min(...ys,0),d=Math.max(...ys,0)
  const k=Math.min((canvas.width-68)/Math.max(b-a,1),(canvas.height-60)/Math.max(d-c,1))
  const cx=canvas.width/2-(a+b)*k/2,cy=canvas.height/2+(c+d)*k/2
  return {k,cx,cy,at:([x,y])=>[cx+k*x,cy-k*y],point:([x,y])=>[clamp(Math.round((x-cx)*10/k)/10,positive?0:-2000,2000),clamp(Math.round((cy-y)*10/k)/10,-2000,2000)]}
}
function drawSketch(canvas,points,selected,view){
  const ctx=canvas.getContext('2d'),{width:w,height:h}=canvas
  ctx.fillStyle='#11151c';ctx.fillRect(0,0,w,h)
  const {cx,cy,k,at}=view
  const grid=10**Math.ceil(Math.log10(18/k))*k
  ctx.strokeStyle='#26303a';ctx.lineWidth=1.5;ctx.beginPath()
  for(let x=cx%grid;x<w;x+=grid){ctx.moveTo(x,0);ctx.lineTo(x,h)}
  for(let y=cy%grid;y<h;y+=grid){ctx.moveTo(0,y);ctx.lineTo(w,y)}
  ctx.stroke();ctx.strokeStyle='#677684';ctx.beginPath();ctx.moveTo(cx,0);ctx.lineTo(cx,h);ctx.moveTo(0,cy);ctx.lineTo(w,cy);ctx.stroke()
  ctx.fillStyle='#ff5e4d24';ctx.strokeStyle='#ff7866';ctx.lineWidth=3
  ctx.beginPath()
  for(const pt of points)ctx.lineTo(...at(pt))
  ctx.closePath();ctx.fill();ctx.stroke()
  points.forEach((pt,i)=>{
    ctx.beginPath();ctx.arc(...at(pt),selected===i?10:7,0,Math.PI*2)
    ctx.fillStyle=i===selected?'#ff4936':'#f4f4f4';ctx.fill()
  })
}
function bindSketch(root,p,mark,mutate){
  let selected=0,view
  const canvas=root.querySelector('canvas')
  const xy=[...root.querySelectorAll('.coords input')]
  function paint(reset=false){
    if(!view||reset)view=sketchFrame(canvas,p.points,p.kind==='lathe')
    drawSketch(canvas,p.points,selected,view)
    xy.forEach((el,i)=>el.value=p.points[selected][i])
    root.querySelector('.removePoint').disabled=p.points.length<4
  }
  const eventXY=e=>{
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.x)*canvas.width/r.width,(e.clientY-r.y)*canvas.height/r.height]
  }
  canvas.onpointerdown=e=>{
    const [x,y]=eventXY(e)
    let near=34,index=-1
    p.points.forEach((pt,i)=>{
      const [a,b]=view.at(pt),d=Math.hypot(a-x,b-y)
      if(d<near){near=d;index=i}
    })
    if(index<0)return
    selected=index;paint()
    let first=true
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove=m=>{
      if(first){mark();first=false}
      p.points[selected]=view.point(eventXY(m));paint();mutate()
    }
    canvas.onlostpointercapture=()=>{canvas.onpointermove=null;paint(true)}
  }
  xy.forEach((el,i)=>el.onchange=()=>{
    if(Number.isFinite(el.valueAsNumber)){
      mark();p.points[selected][i]=clamp(el.valueAsNumber,p.kind==='lathe'&&i===0?0:-2000,2000)
      mutate()
    }
    paint(true)
  })
  root.querySelector('.addPoint').onclick=()=>{
    if(p.points.length>=96)return
    const a=p.points[selected],b=p.points[(selected+1)%p.points.length]
    mark();p.points.splice(++selected,0,a.map((x,i)=>(x+b[i])/2));paint(true);mutate()
  }
  root.querySelector('.removePoint').onclick=()=>{
    mark();p.points.splice(selected,1);selected=Math.min(selected,p.points.length-1);paint(true);mutate()
  }
  paint()
}

export async function designPanel(api,editing=false){
  const {modal,title,commit,put,close,esc}=api
  const old=editing?api.selected:null
  try{await enableDesign()}catch(e){api.notify(e.message);return}
  api.pause()
  const frame=old?clamp(api.f,old.start,old.start+old.len-1):0
  const pose=old&&evaluated(old,frame)
  const time=old?source(old,frame)/FPS:0
  let design=clone(old?.design||preset()),index=0,view=camera(pose)
  let exploded=pose?.explode??0,mesh,raf=0,solo=false,dirty=false,valid=false
  const stack=[]
  const el=id=>modal.querySelector('#'+id)
  title('Design 3D',`<div class="formHeader">
    <strong>Design 3D</strong>
    <input id="assemblyName" aria-label="Assembly name" maxlength="64">
    <button id="dUndo" disabled title="Undo part change">↶ Undo</button>
    <button id="saveObj" title="Export visible geometry in millimetres">Save OBJ</button>
    <button id="dCancel">Cancel</button>
    <button class="primary" id="place">${old?'Apply changes':'Add to timeline'}</button>
  </div>
  <div class="designGrid">
    <section class="parts">
      <h4>Assembly <small class="push">mm</small></h4>
      <select id="presets" aria-label="Load example"><option value="">Load example…</option><option value="drive">Drive gear</option><option value="coil">Spring guide</option><option value="blank">Single block</option></select>
      <div id="tree"></div>
      <h4>Add part</h4>
      <div id="partButtons">${Object.entries(types).map(([k,s])=>`<button data-new="${k}"><b>+</b> ${s}</button>`).join('')}</div>
    </section>
    <section class="dViewer">
      <div class="viewTools"><button id="dIso">3D</button><button id="dFront">Front</button><button id="dSide">Side</button><button id="dExplode" aria-pressed="${!!exploded}">Explode</button><button id="dSolo" aria-pressed="false">Isolate</button><span class="push mono" id="viewScale"></span></div>
      <div id="viewArea"><canvas width="1000" height="780" id="designPreview"></canvas></div>
      <div id="dInfo"></div>
      <div class="moveHelp">Drag to orbit · Scroll to zoom · Select parts in Assembly</div>
    </section>
    <section id="dimensions"></section>
  </div>
  <footer class="formBar"><span>${old?'Changes affect this clip only.':'New parts start at the origin. Set X, Y and Z to position them.'}</span>
    ${old?'<label><input type="checkbox" id="useCamera"> Use this view at playhead</label>':'<label>Clip length <input id="clipSeconds" type="number" min="1" max="600" value="8"> s</label>'}
  </footer>`)
  modal.classList.add('designer')
  modal.addEventListener('close',()=>{
    modal.classList.remove('designer');cancelAnimationFrame(raf)
  },{once:true})
  if(old?.keys.length&&!active(old,api.f)){
    el('useCamera').disabled=true
    el('useCamera').parentNode.title='Move the playhead inside this clip to change its camera.'
  }
  const cv=el('designPreview'),ctx=cv.getContext('2d',{alpha:false})
  const current=()=>design.parts[index]
  function mark(){
    stack.push({design:clone(design),index})
    if(stack.length>50)stack.shift()
    el('dUndo').disabled=false
  }
  function update(){
    cancelAnimationFrame(raf)
    raf=requestAnimationFrame(()=>{
      try{
        if(dirty||!mesh){
          mesh=meshFor(clone(design))
          dirty=false
        }
        const visible=solo?meshFor({parts:[{...current(),visible:true}]}):mesh
        renderModel(ctx,cv.width,cv.height,time,{...modelDefaults,...view,mesh:visible,explode:+exploded,speed:pose?.speed??0,rotation:pose?.rotation??0},true)
        el('viewScale').textContent=view.zoom.toFixed(2)+'×'
        el('dInfo').textContent=visible.vertices.length/3+' vertices   ·   '+visible.indices.length/3+' triangles   ·   '+(solo?'Isolated part':design.parts.filter(p=>p.visible).length+' parts')
        valid=true
      }catch(e){valid=false;el('dInfo').textContent=e.message}
      el('dInfo').classList.toggle('problem',!valid)
      el('place').disabled=el('saveObj').disabled=!valid
    })
  }
  function mutate(){dirty=true;valid=false;el('place').disabled=el('saveObj').disabled=true;update()}
  function buttons(){
    el('tree').innerHTML=design.parts.map((p,i)=>`<div class="partLine">
      <button data-pick="${i}" aria-pressed="${i===index}"><i style="background:${p.color}"></i><span>${esc(p.name)}</span></button>
      <button title="Toggle visibility" data-visible="${i}">${p.visible?'◉':'○'}</button></div>`).join('')
    el('tree').querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{index=+b.dataset.pick;refresh()})
    el('tree').querySelectorAll('[data-visible]').forEach(b=>b.onclick=()=>{
      const p=design.parts[+b.dataset.visible]
      mark();p.visible=!p.visible;refresh()
    })
    el('partButtons').querySelectorAll('button').forEach(b=>b.disabled=design.parts.length>=40)
  }
  function refresh(){
    el('assemblyName').value=design.name
    const p=current()
    const field=k=>{
      const [min,max,step]=limits[k]||(k.startsWith('r')?[-360,360,1]:[-2000,2000,.1])
      return `<label>${label[k]||k.at(-1).toUpperCase()}<input type="number" data-attr="${k}" min="${min}" max="${max}" step="${step||.1}" value="${p[k]}"></label>`
    }
    const props=el('dimensions')
    props.innerHTML=`<h4>${types[p.kind]} <span class="push">${index+1} / ${design.parts.length}</span></h4>
      <input id="partName" aria-label="Part name" maxlength="40" value="${esc(p.name)}">
      <div class="duo"><button id="dDuplicate">Duplicate</button><button id="dRemove">Remove</button></div>
      ${p.points?`<div id="profile"><h4>${p.kind==='lathe'?'Profile · radius / Z':'Outline · X / Y'}</h4>
        <canvas width="464" height="276" aria-label="Drag sketch vertices"></canvas>
        <div class="coords"><input type="number" aria-label="First coordinate"><input type="number" aria-label="Second coordinate"></div>
        <div class="duo"><button class="addPoint">+ Point</button><button class="removePoint">− Point</button></div>
        <small>Drag a vertex or edit its coordinates.</small></div>`:''}
      <h4>Dimensions · mm</h4><div class="numbers">${dimensions[p.kind].map(field).join('')}</div>
      <h4>Position · mm</h4><div class="numbers xyz">${['x','y','z'].map(field).join('')}</div>
      <h4>Rotation · degrees</h4><div class="numbers xyz">${['rx','ry','rz'].map(field).join('')}</div>
      <h4>Radial array · Z</h4><div class="numbers">${['copies','pitch'].map(field).join('')}</div>
      <h4>Part motion</h4><div class="numbers">${['spread','spin'].map(field).join('')}</div>
      <small>Preview separation with Explode. Spin plays on the timeline.</small>
      <h4>Finish</h4><div class="swatches">${rgbOptions.map(col=>`<button data-rgb="${col}" style="background:${col}" title="${col}"></button>`).join('')}<input type="color" id="mat" aria-label="Custom finish" value="${p.color}"></div>
      <div class="numbers">${field('metal')}</div>`
    buttons()
    if(p.points)bindSketch(el('profile'),p,mark,mutate)
    el('partName').onchange=e=>{mark();p.name=e.target.value.trim()||types[p.kind];buttons()}
    for(const input of props.querySelectorAll('[data-attr]')){
      let changed=false
      input.oninput=()=>{
        if(!Number.isFinite(input.valueAsNumber))return
        if(!changed){mark();changed=true}
        const v=clamp(input.valueAsNumber,+input.min,+input.max)
        p[input.dataset.attr]=input.step==='1'?Math.round(v):v
        mutate()
      }
      input.onchange=()=>{changed=false;input.value=p[input.dataset.attr]}
    }
    const finish=col=>{mark();el('mat').value=p.color=col;buttons();mutate()}
    el('mat').onchange=e=>finish(e.target.value)
    for(const b of props.querySelectorAll('[data-rgb]'))b.onclick=()=>finish(b.dataset.rgb)
    el('dDuplicate').disabled=design.parts.length>=40
    el('dDuplicate').onclick=()=>add({...clone(p),x:p.x+12,name:p.name+' copy'})
    el('dRemove').disabled=design.parts.length===1
    el('dRemove').onclick=()=>{mark();design.parts.splice(index,1);index=Math.min(index,design.parts.length-1);refresh()}
    mutate()
  }
  function add(p){
    mark();design.parts.push(p);index=design.parts.length-1
    el('dimensions').scrollTop=0;refresh()
    el('tree').lastChild.scrollIntoView({block:'nearest'})
  }
  el('partButtons').querySelectorAll('button').forEach(b=>b.onclick=()=>add(part(b.dataset.new)))
  el('presets').onchange=e=>{
    if(!e.target.value)return
    mark();design=preset(e.target.value);index=0;view=camera();e.target.value='';refresh()
  }
  el('dUndo').onclick=()=>{
    if(stack.length){({design,index}=stack.pop());refresh()}
    el('dUndo').disabled=!stack.length
  }
  el('assemblyName').onchange=e=>{mark();design.name=e.target.value.trim()||'Assembly'}
  el('dCancel').onclick=close
  el('dExplode').onclick=e=>{exploded=!exploded;e.target.setAttribute('aria-pressed',exploded);update()}
  el('dSolo').onclick=e=>{solo=!solo;e.target.setAttribute('aria-pressed',solo);update()}
  el('dIso').onclick=()=>{view=camera();update()}
  el('dFront').onclick=()=>{view={orbit:0,tilt:0,zoom:1.15};update()}
  el('dSide').onclick=()=>{view={orbit:90,tilt:0,zoom:1.15};update()}
  cv.onpointerdown=e=>{
    cv.setPointerCapture(e.pointerId)
    const start={...view}
    cv.onpointermove=m=>{
      view.orbit=start.orbit+(m.clientX-e.clientX)*.55;view.tilt=start.tilt-(m.clientY-e.clientY)*.42
      clampCamera(view);update()
    }
    cv.onlostpointercapture=()=>cv.onpointermove=null
  }
  cv.onwheel=e=>{e.preventDefault();view.zoom-=e.deltaY*.001;clampCamera(view);update()}
  el('saveObj').onclick=()=>{
    if(!valid)return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([objText(design)],{type:'text/plain'}));a.download=design.name+'.obj'
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000)
  }
  el('place').onclick=()=>{
    if(!valid)return
    const length=clamp(Math.round((el('clipSeconds')?.valueAsNumber||8)*FPS),FPS,18000)
    commit(()=>{
      if(old){
        old.design=design;old.name=design.name
        if(el('useCamera').checked){
          const change={...view,explode:+exploded}
          if(old.keys.length&&active(old,api.f))keyframe(old,api.f,change)
          else if(!old.keys.length)Object.assign(old,change)
        }
      }else put(make('model',design.name,api.f,length,{...modelDefaults,...view,design,speed:0,keys:[
        {at:0,...view,explode:0},{at:length-1,...view,explode:+exploded,orbit:view.orbit>110?view.orbit-60:view.orbit+60}
      ]}),'Design')
    })
    close()
    if(matchMedia('(max-width:990px)').matches)document.getElementById('library').hidden=true
  }
  refresh()
}
