import {make,clamp,FPS} from './edit.js'

// The same source-frame kernel serves designer, preview and MP4 export.
// One instance per JavaScript realm. No frame-specific Wasm allocations.
let engine
export function openMotion(bytes){
  if(!engine)engine=(async()=>{
    if(!bytes){
      const r=await fetch(new URL('./blood-motion.wasm',import.meta.url))
      if(!r.ok)throw Error('Blood motion module could not be loaded.')
      bytes=await r.arrayBuffer()
    }
    const {instance}=await WebAssembly.instantiate(bytes,{})
    const e=instance.exports
    e.__wasm_call_ctors?.()
    const out=e.blood_alloc(1024,16)
    if(!out)throw Error('Could not allocate the motion buffer.')
    core={e,out,p:new Float32Array(e.memory.buffer,out,208),v:new Float32Array(e.memory.buffer,out+832,24)}
    return true
  })().catch(err=>{engine=null;throw err})
  return engine
}
let core
function pose(at,len,n,values){
  if(!core)throw Error('Load Blood motion before rendering graphics.')
  const {e,p,out,v}=core
  if(!e.motion_pose(out,p.length,Math.max(0,Math.round(at)),clamp(Math.round(len),1,108000),n))
    throw Error('Motion parameters exceed graphic limits.')
  if(values){
    v.set(values)
    if(!e.motion_chart(out+832,values.length,out,p.length))throw Error('Invalid chart.')
  }
  return p
}
const white='#fcfcfe',dim='#bec6d2',dark='#10131bf5',mono='OpenMono,monospace'
const colors=['#ff4359','#ffae38','#64ddcb','#5ab1ff','#bc97ff','#e4ecf6']
const layouts={
  title:['Kinetic title','From motion to force','Working principle'],
  arrow:['Callout','Drive shaft',''],
  measure:['Dimension','86 mm',''],
  chart:['Chart','Cycle time','Seconds per part'],
  code:['Code focus','Motor control',''],
  diagram:['Signal flow','From sensor to screen',''],
  brand:['Signature','Your name','Engineering'],
  wipe:['Colour wipe','Colour wipe',''],
  dip:['Dip to black','Dip to black','']
}
const transition=k=>k==='wipe'||k==='dip'
const parseLines=s=>String(s||'').split(/\n/).map(v=>v.trim()).filter(Boolean)
export function chartData(raw){
  const rows=parseLines(raw)
  if(rows.length<2||rows.length>12)throw Error('Enter 2–12 lines of label, value.')
  return rows.map(line=>{
    const [name,value,...more]=line.split(',').map(s=>s.trim()),n=Number(value)
    if(!name||!value||more.length||!Number.isFinite(n)||Math.abs(n)>1e9)throw Error('Use a label and a finite value on each line, e.g. Shift A, 24.')
    return {name,value:n}
  })
}
const codePattern=/(\/\/.*|#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:fn|let|const|if|else|return|for|def|while|match|true|false|pub|import|mut|class|in|and|or|void|int|float|var|function|async|await)\b|\b\d+(?:\.\d+)?\b)/g
function pen(ctx,u){
  function box(x,y,w,h,color,r=12){
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r*u);ctx.fill()
  }
  function line(x,y,xx,yy,color,thick=3){
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx,yy)
    ctx.lineWidth=thick*u;ctx.strokeStyle=color;ctx.stroke()
  }
  function dot(x,y,r,color){
    ctx.beginPath();ctx.arc(x,y,r*u,0,2*Math.PI)
    ctx.fillStyle=color;ctx.fill()
  }
  function text(value,x,y,max,size=40,color=white,align='left',family='Arial,sans-serif',weight=700){
    ctx.font=weight+' '+size*u+'px '+family
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color
    ctx.fillText(String(value),x,y,Math.max(1,max))
  }
  return {box,line,dot,text}
}
function typography(ctx,w,h,c,u,accent){
  const size=clamp(c.size||64,20,150)*u,words=c.name.trim().split(/\s+/).slice(0,64)
  const p=pose(c.frame,c.span,words.length)
  const hold=!!c.motion?.hold
  ctx.font='800 '+size+'px Arial,sans-serif'
  const gap=ctx.measureText(' ').width,rows=[[]]
  let extent=0
  const phrase=c.highlight?.toLowerCase()||'',sentence=words.join(' ').toLowerCase(),emphasis=sentence.indexOf(phrase)
  let start=0
  words.forEach((word,i)=>{
    const width=Math.min(w*.85,ctx.measureText(word).width)
    if(extent&&extent+gap+width>w*.85){extent=0;rows.push([])}
    const mark=phrase&&emphasis>=0&&start+word.length>emphasis&&start<emphasis+phrase.length
    rows.at(-1).push({word,width,i,mark});extent+=width+gap;start+=word.length+1
  })
  // Same line spacing as plain text clips: separate boxes, even gaps.
  const step=size*1.42,box=size*1.18
  const height=rows.length*step
  const factor=Math.min(1,h*.72/height)
  const centre=clamp(h*(.5+(c.y||0)/100),height*factor/2+20*u,h-height*factor/2-20*u)
  ctx.translate(w/2,centre);ctx.scale(factor,factor)
  ctx.textAlign='left';ctx.textBaseline='middle'
  ctx.globalAlpha*=hold?1:p[0]
  rows.forEach((row,i)=>{
    const y=(i-(rows.length-1)/2)*step
    const width=row.reduce((v,r)=>v+r.width+gap,-gap)
    let x=-width/2
    ctx.beginPath();ctx.roundRect(x-18*u,y-box/2,width+36*u,box,8*u)
    ctx.fillStyle='#07090de8';ctx.fill()
    for(const token of row){
      const a=hold?1:p[16+token.i*3]
      ctx.save();ctx.globalAlpha*=a;ctx.fillStyle=token.mark?accent:white
      ctx.fillText(token.word,x,y+(1-a)*size*.3,Math.max(1,token.width));ctx.restore()
      x+=token.width+gap
    }
  })
}
export function renderMotion(ctx,w,h,c,localFrame=0,trackingPoint=null){
  const m=c.motion||{},k=m.kind,span=Math.max(m.span||0,(c.off||0)+c.len)
  const accent=c.color||colors[0],u=Math.min(w,h)/1080
  const {line,box,dot,text}=pen(ctx,u)
  const tall=h>w
  const chart=k==='chart'?chartData(m.data):null
  const labels=k==='diagram'?parseLines(m.nodes).slice(0,6):null
  const lines=k==='code'?String(m.code||'').split(/\n/).slice(0,14):null
  const count=chart?.length||labels?.length||lines?.length||0
  const p=pose(localFrame,span,count,chart?.map(r=>r.value))
  ctx.save()
  try{
    if(transition(k)){
      if(k==='dip'){ctx.globalAlpha*=p[6];ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
      else{
        const a=w*p[4],b=w*p[5]
        ctx.fillStyle=accent;ctx.fillRect(b,0,a-b,h)
        ctx.fillStyle='#0c1019'
        ctx.fillRect(Math.min(a,b+.05*w),0,Math.max(0,a-b-.1*w),h)
      }
      return
    }
    ctx.translate(w*(.5+(c.x||0)/100),h*(.5+(k==='title'?0:(c.y||0)/100)))
    ctx.scale(c.scale||1,c.scale||1);ctx.translate(-w/2,-h/2)
    if(k==='title')return typography(ctx,w,h,{...c,span,frame:localFrame},u,accent)
    // Part callouts stay readable for the whole clip. Other overlays keep
    // the motion intro and outro fade.
    ctx.globalAlpha*=m.part?1:p[0]
    if(k==='arrow'||k==='measure'){
      const tracked=(m.track||m.part)&&trackingPoint
      const x=tracked?tracked.x:m.targetX??.5,y=tracked?tracked.y:m.targetY??.5
      const size=clamp(c.size||42,20,100)
      ctx.font='700 '+size*u+'px Arial,sans-serif'
      const label=Math.min(w*.56,ctx.measureText(c.name).width+60*u),lh=(size+40)*u
      const {e,out}=core
      e.motion_leader(out,p.length,w,h,x,y,m.endX??.72,m.endY??.5,label)
      let [tx,ty,cx,cy,ex,ey]=p.subarray(8,14)
      // A part label sits at the offset's distance from its anchor. Auto
      // placement turns the offset away from the model centre, continuously,
      // so the label clears the model without jumping sides as it turns.
      // Hidden or off-screen anchors stay drawn: the leader aims at the
      // nearest visible sample and the label keeps a readable opacity.
      if(k==='arrow'&&m.part&&tracked){
        const inset=36*u
        const ax=tracked.hidden&&Number.isFinite(tracked.vx)?tracked.vx:x
        const ay=tracked.hidden&&Number.isFinite(tracked.vy)?tracked.vy:y
        let dx=(m.labelX??.16)*w,dy=(m.labelY??-.14)*h
        if(m.place!=='fixed'&&tracked.cx!==undefined){
          const vx=(ax-tracked.cx)*w+dx*.35,vy=(ay-tracked.cy)*h+dy*.35,n=Math.hypot(vx,vy)||1,r=Math.hypot(dx,dy)
          dx=vx/n*r;dy=vy/n*r
        }
        tx=clamp(ax*w,8*u,w-8*u);ty=clamp(ay*h,8*u,h-8*u)
        cx=clamp(tx+dx,label/2+inset,w-label/2-inset)
        cy=clamp(ty+dy,lh/2+inset,h-lh/2-inset)
        const fade=m.occlude===false||!tracked.hidden?1:.62
        ctx.globalAlpha*=fade
        // Slide vertically clear of labels already on this frame, keeping
        // the side of each one this label is on, so the shift is gradual.
        if(tracked.placed){
          const gap=10*u
          for(const r of tracked.placed)
            if(Math.abs(cx-r.x)<(label+r.w)/2+gap&&Math.abs(cy-r.y)<(lh+r.h)/2+gap)
              cy=cy<r.y?r.y-(lh+r.h)/2-gap:r.y+(lh+r.h)/2+gap
          cy=clamp(cy,lh/2+inset,h-lh/2-inset)
          tracked.placed.push({x:cx,y:cy,w:label,h:lh})
        }
      }
      function tag(x,y){
        box(x-label/2,y-lh/2,label,lh,dark)
        box(x-label/2,y-lh/2,8*u,lh,accent,3)
        text(c.name,x+3*u,y,label-44*u,size,white,'center')
      }
      function arrow(x,y,bx,by){
        const angle=Math.atan2(by-y,bx-x)
        for(const d of [-.5,.5])line(x,y,x+23*u*Math.cos(angle+d),y+23*u*Math.sin(angle+d),accent,6)
      }
      if(k==='arrow'){
        const grow=m.part?1:p[2]
        const x=tx+(cx-tx)*grow,y=ty+(cy-ty)*grow
        const angle=Math.atan2(cy-ty,cx-tx)
        line(tx,ty,x,y,dark,10);line(tx,ty,x,y,accent,5)
        dot(tx,ty,m.part?10:p[14],accent);dot(tx,ty,6,white)
        arrow(tx+26*u*Math.cos(angle),ty+26*u*Math.sin(angle),cx,cy)
        tag(cx,cy)
      }else{
        line(tx,ty,ex,ey,dark,10);line(tx,ty,ex,ey,accent,5)
        const angle=Math.atan2(ey-ty,ex-tx),dx=25*u*Math.sin(angle),dy=25*u*Math.cos(angle)
        for(const [a,b] of [[tx,ty],[ex,ey]])line(a-dx,b+dy,a+dx,b-dy,accent,4)
        arrow(tx,ty,ex,ey);arrow(ex,ey,tx,ty)
        tag(clamp((tx+ex)/2,label/2+16*u,w-label/2-16*u),clamp((ty+ey)/2-60*u,lh/2+10*u,h-lh))
      }
      return
    }
    ctx.translate(0,32*u*p[1])
    if(k==='brand'){
      const x=w*.057,y=h*.78,width=Math.min(800*u,w*.72)
      box(x,y,width,154*u,dark,12)
      box(x,y,width*p[2],7*u,accent,3)
      text(m.brand||c.name,x+32*u,y+60*u,width-64*u,54)
      text(m.detail||'',x+32*u,y+113*u,width-64*u,26,dim,'left',mono,400)
      return
    }
    const width=Math.min(w*.88,1450*u),left=(w-width)/2
    const height=(k==='diagram'&&tall?230+count*170:k==='code'?244+count*44:660)*u
    const top=(h-height)/2,l=left+60*u,r=left+width-60*u,b=top+height-76*u
    box(left,top,width,height,dark,26)
    box(l,top+44*u,92*u*p[2],7*u,accent,3)
    text(c.name,l,top+106*u,width-120*u,55)
    if(k==='chart'){
      text(m.detail||'',l,top+167*u,r-l,29,dim,'left',mono,400)
      const base=b-57*u,depth=282*u
      for(let i=0;i<=3;i++)line(l,base-depth*i/3,r,base-depth*i/3,'#373b47',2)
      const zero=base-depth*(1-p[8])
      line(l,zero,r,zero,'#808792',2)
      const gap=(r-l)/count,d=Math.min(115*u,gap*.55)
      const points=chart.map((datum,i)=>[l+p[17+i*3]*(r-l),base-depth*(1-p[18+i*3])])
      chart.forEach(({name,value},i)=>{
        const [x,y]=points[i]
        if(m.style==='line'){
          if(i)line(...points[i-1],x,y,accent,7)
          dot(x,y,12,white);dot(x,y,7,accent)
        }else if(y!==zero)box(x-d/2,Math.min(y,zero),d,Math.abs(y-zero),accent,5)
        text(name,x,b+13*u,gap*.91,29,dim,'center')
        text(value,x,y+(value<0?29:-29)*u,gap*.91,31,white,'center')
      })
    }else if(k==='code'){
      const maxChars=Math.max(1,...lines.map(s=>Array.from(s).length))
      const fs=Math.min(32*u,(r-l-90*u)/(.61*maxChars))
      ctx.font=fs+'px monospace'
      const step=ctx.measureText('M').width
      lines.forEach((s,i)=>{
        ctx.save();ctx.globalAlpha*=p[16+3*i]
        const y=top+(199+44*i)*u
        if(i+1===m.focus){
          box(l-14*u,y-22*u,r-l+28*u,44*u,'#363744',4)
          box(l-14*u,y-22*u,6*u,44*u,accent,1)
        }
        text(i+1,l,y,56*u,24,dim,'left','monospace',400)
        let x=l+72*u
        for(const [j,token] of s.split(codePattern).entries()){
          if(!token)continue
          const color=j%2===0?white:/^(#|\/\/)/.test(token)?'#8493a2':/^['"]/.test(token)?'#7fe5bd':/^\d/.test(token)?'#ffd38a':'#ff879a'
          text(token,x,y,Math.max(1,r-x),fs/u,color,'left','monospace',400)
          x+=step*Array.from(token).length
        }
        ctx.restore()
      })
    }else if(k==='diagram'){
      const gap=(tall?b-top-145*u:r-l)/count,d=tall?r-l:gap*.76,ht=tall?101*u:144*u
      const points=labels.map((v,i)=>[tall?w/2:l+(i+.5)*gap,tall?top+145*u+(i+.5)*gap:top+height*.62])
      labels.forEach((v,i)=>{
        const [x,y]=points[i]
        if(i<count-1){
          const f=p[18+i*3],dx=tall?0:d/2,dy=tall?ht/2:0
          const a=x+dx,b=y+dy,c=points[i+1][0]-dx,e=points[i+1][1]-dy
          line(a,b,c,e,dim,4)
          if(f>0&&f<1)dot(a+(c-a)*f,b+(e-b)*f,10,accent)
        }
        ctx.save();ctx.globalAlpha*=p[16+i*3]
        box(x-d/2,y-ht/2,d,ht,'#2c3441',11)
        box(x-d/2,y-ht/2,d,6*u,accent,3)
        text(v,x,y,d-36*u,37,white,'center')
        ctx.restore()
      })
    }
  }finally{ctx.restore()}
}

// Designer edits a private copy. Only committing touches the timeline.
export async function motionPanel(api,editing=false){
  const old=editing?api.selected:null
  if(editing&&!old?.motion)return
  api.pause()
  try{await openMotion()}catch(err){api.notify(err.message);return}
  const {modal,esc}=api,screen=document.getElementById('screen')
  const presetKey='bloodshot.signature.v1'
  let preset={}
  try{preset=JSON.parse(localStorage.getItem(presetKey))||{}}catch{}
  const c=old?structuredClone(old):make('text',layouts.title[1],api.f,4*FPS,{color:preset.color||colors[0],size:66,highlight:'force'})
  const m=c.motion={
    kind:'title',targetX:.35,targetY:.5,endX:.7,endY:.5,style:'bars',
    data:'Before, 38\nTrial, 26\nAfter, 19',nodes:'Sensor\nController\nActuator',
    code:'fn speed(rpm: f32) -> f32 {\n    let hz = rpm / 60.0\n    return hz\n}',focus:2, ...c.motion
  }
  const option=(k,v)=>`<option value="${k}" ${k===m.kind?'selected':''}>${esc(v)}</option>`
  const field=(label,id,val,extra='maxlength="150"')=>`<label>${label}<input name="${id}" value="${esc(val)}" ${extra}></label>`
  const area=(label,id,val)=>`<label>${label}<textarea name="${id}" spellcheck="false" rows="4" maxlength="1800">${esc(val)}</textarea></label>`
  const coord=(point,axis)=>field(axis.toUpperCase()+' %',point+axis.toUpperCase(),Math.round(100*m[point+axis.toUpperCase()]),'type="number" min="0" max="100" required')
  modal.classList.add('motionPanel')
  api.title(old?'Edit graphic':'Motion graphics',`
    <section class="motionBody"><div class="motionMonitor"><canvas></canvas><p></p></div>
    <form class="motionControls">
    <label>Graphic<select name="kind">${Object.entries(layouts).map(([k,[v]])=>option(k,v)).join('')}</select></label>
    <div data-types="title arrow measure chart code diagram brand">${field('Text or value','headline',c.name)}</div>
    <div data-types="title">${field('Highlight phrase','highlight',c.highlight||'')}</div>
    <div data-types="chart brand">${field('Subtitle','detail',m.detail||'')}</div>
    <div data-types="chart">
      <label>Style<select name="style"><option value="bars">Bars</option><option value="line" ${m.style==='line'?'selected':''}>Line</option></select></label>
      ${area('Label, value · 2–12 rows','data',m.data)}
    </div>
    <div data-types="code">${area('Code · up to 14 lines','code',m.code)}
      ${field('Focus line','focus',m.focus,'type="number" min="1" max="14" required')}</div>
    <div data-types="diagram">${area('Components · 2–6 lines','nodes',m.nodes)}</div>
    <div data-types="arrow">${m.part?`<p>Anchored to the 3D part ${esc(m.part)}. Change the part in the inspector.</p>`:''}<label class="motionCheck" ${m.part?'hidden':''}><input type="checkbox" name="track" ${m.track?'checked':''}> Follow Covryn track when available</label></div>
    <div data-types="measure arrow">Anchor<div class="motionPair">${coord('target','x')}${coord('target','y')}</div></div>
    <div data-types="measure">End<div class="motionPair">${coord('end','x')}${coord('end','y')}</div></div>
    <div data-types="title arrow measure chart code diagram brand wipe">
      <div class="motionPalette">${colors.map(color=>`<button type="button" data-color="${color}" aria-label="Accent ${color}" style="background:${color}"></button>`).join('')}
      <input name="accent" type="color" aria-label="Custom accent" value="${esc(c.color||colors[0])}"></div>
    </div>
    <div data-types="brand"><label class="motionCheck"><input type="checkbox" name="remember"> Remember this signature and accent</label></div>
    </form></section>
    <div class="motionError" role="alert"></div>
    <footer><button id="motionCancel">Cancel</button><button class="primary" id="motionSave">${old?'Save graphic':'Add to timeline'}</button></footer>`)
  const form=modal.querySelector('form'),v=form.elements,error=modal.querySelector('.motionError')
  const canvas=modal.querySelector('canvas'),ctx=canvas.getContext('2d')
  const bg=document.createElement('canvas'),tall=api.p.tall
  const w=canvas.width=bg.width=tall?540:960,h=canvas.height=bg.height=tall?960:540
  if(!old&&screen)bg.getContext('2d').drawImage(screen,0,0,w,h)
  let then=performance.now(),raf,valid=false,endPoint=false
  function update(){
    const k=v.kind.value
    if(k!==m.kind){
      v.headline.value=k==='brand'&&preset.name?preset.name:layouts[k][1]
      v.detail.value=k==='brand'&&preset.detail?preset.detail:layouts[k][2]
      endPoint=false;then=performance.now()
    }
    for(const group of form.querySelectorAll('[data-types]')){
      group.hidden=!group.dataset.types.split(' ').includes(k)
      for(const input of group.querySelectorAll('input,textarea,select'))input.disabled=group.hidden
    }
    const help=modal.querySelector('.motionMonitor p')
    const pointer=k==='arrow'||k==='measure'
    canvas.style.cursor=pointer?'crosshair':'default'
    help.textContent=k==='measure'?'Click to set the '+(endPoint?'end':'start')+' point. The value is a manual label.':k==='arrow'?'Click to place the anchor. The preview shows its fallback position.':transition(k)?'Place the playhead on a cut before adding. Trim the overlay on the timeline.':'Trim or move this overlay on the timeline.'
    if(!old){
      c.len=transition(k)?24:4*FPS
      c.start=Math.max(0,api.f-(transition(k)?12:0))
      c.len=Math.min(c.len,108000-c.start)
      m.span=c.len
    }
    c.color=v.accent.value
    c.name=transition(k)?layouts[k][1]:v.headline.value.trim()
    c.highlight=v.highlight.value.trim()
    Object.assign(m,{kind:k,detail:v.detail.value,track:k==='arrow'&&v.track.checked,
      data:v.data.value,nodes:v.nodes.value,style:v.style.value,code:v.code.value,focus:+v.focus.value})
    if(k==='brand')m.brand=c.name
    for(const key of ['targetX','targetY','endX','endY'])m[key]=+v[key].value/100
    error.textContent='';valid=false
    try{
      if(!c.name)throw Error('Enter a label.')
      if(k==='chart')chartData(m.data)
      if(k==='code'&&(!m.code.trim()||m.code.split('\n').length>14||m.focus>m.code.split('\n').length))throw Error('Use 1–14 lines of code and focus an existing line.')
      if(k==='diagram'&&!(parseLines(m.nodes).length>=2&&parseLines(m.nodes).length<=6))throw Error('Enter 2–6 component names.')
      if(k==='title'&&c.name.split(/\s+/).length>64)throw Error('Use up to 64 words.')
      if(k==='measure'&&m.targetX===m.endX&&m.targetY===m.endY)throw Error('Choose two different points.')
      valid=form.checkValidity()
    }catch(err){error.textContent=err.message}
  }
  function frame(now){
    if(!modal.open||!canvas.isConnected)return
    ctx.fillStyle='#252d38';ctx.fillRect(0,0,w,h)
    ctx.drawImage(bg,0,0)
    if(valid)renderMotion(ctx,w,h,c,c.off+Math.floor((now-then)*FPS/1000)%Math.max(c.len,1))
    raf=requestAnimationFrame(frame)
  }
  form.oninput=update
  form.onsubmit=e=>e.preventDefault()
  form.querySelectorAll('[data-color]').forEach(btn=>btn.onclick=()=>{v.accent.value=btn.dataset.color;update()})
  canvas.onclick=e=>{
    if(!['arrow','measure'].includes(m.kind))return
    const b=canvas.getBoundingClientRect(),key=endPoint?'end':'target'
    const position=(value,offset)=>clamp(Math.round(50+(value*100-50-offset)/(c.scale||1)),0,100)
    v[key+'X'].value=position((e.clientX-b.left)/b.width,c.x)
    v[key+'Y'].value=position((e.clientY-b.top)/b.height,c.y)
    if(m.kind==='measure')endPoint=!endPoint
    update()
  }
  modal.querySelector('#motionSave').onclick=()=>{
    update()
    if(!valid){form.reportValidity();return}
    if(c.len<1){error.textContent='The timeline ends at one hour.';return}
    if(m.kind==='brand'&&v.remember.checked){
      try{localStorage.setItem(presetKey,JSON.stringify({name:c.name,detail:m.detail,color:c.color}))}
      catch{api.notify('Could not remember this signature in browser storage.')}
    }
    // Keep only the fields in the chosen design. In particular, do not save
    // code pasted into a discarded template in a project or undo snapshot.
    const fields={
      title:[],arrow:['targetX','targetY','track','part','at','labelX','labelY','place','occlude'],measure:['targetX','targetY','endX','endY'],
      chart:['detail','style','data'],code:['code','focus'],diagram:['nodes'],
      brand:['brand','detail'],wipe:[],dip:[]
    }
    c.motion=Object.fromEntries(['kind','span',...fields[m.kind]].map(key=>[key,m[key]]))
    api.commit(()=>{if(old)Object.assign(old,c);else api.put(c,transition(m.kind)?'Transitions':'Motion')})
    api.close()
  }
  modal.querySelector('#motionCancel').onclick=()=>api.close()
  modal.addEventListener('close',()=>{cancelAnimationFrame(raf);modal.classList.remove('motionPanel')},{once:true})
  update();frame(then)
}
