import {planGroupMove} from './groups.js'
import {renderModel} from './model.js'
import {icon} from './icons.js'
import {active,clamp,fit,duration,frameText,FPS,track,end,syncSourceRanges,groupMembers} from './edit.js'
import {media,trackLevels,canUseAudio} from './media.js'
import {trackingSegments} from './tracking.js'
const $=id=>document.getElementById(id)
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const thumbCache=new WeakMap()
export function thumb(a){
  if(!a)return $('thumb').firstChild
  if(thumbCache.has(a))return thumbCache.get(a)
  const el=canvas(112,64),ctx=el.getContext('2d')
  if(a.image||a.video)ctx.drawImage(a.image||a.video,0,0,112,64)
  else if(a.mesh){
    ctx.fillStyle='#ff9b89';ctx.font='bold 26px sans-serif';ctx.textAlign='center'
    ctx.fillText(a.mesh.format==='step'?'STEP':(/\.(obj|glb|gltf)$/i.exec(a.name)?.[1]||'3D').toUpperCase(),56,42)
  }else if(a.audio)paintWave(ctx,peaks(a.audio,0,a.len,112),1)
  thumbCache.set(a,el)
  return el
}
// Sample all channels, then cache this small display envelope until the
// next timeline layout. Moving a fader never re-reads the audio buffer.
function peaks(buffer,off,len,width){
  const result=new Float32Array(width),s=buffer.sampleRate/FPS,block=len*s/width
  const step=Math.max(1,Math.floor(block/60))
  for(let k=0;k<buffer.numberOfChannels;k++){
    const ch=buffer.getChannelData(k)
    for(let x=0;x<width;x++){
      const i=Math.floor(off*s+x*block),stop=Math.min(ch.length,i+block)
      for(let j=i;j<stop;j+=step)result[x]=Math.max(result[x],Math.abs(ch[j]))
    }
  }
  return result
}
function paintWave(ctx,values,level){
  const {width:w,height:h}=ctx.canvas
  ctx.clearRect(0,0,w,h)
  for(let x=0;x<w;x++){
    const peak=values[x]*level,bar=Math.max(1,h*Math.sqrt(Math.min(peak,1)))
    ctx.fillStyle=peak>1?'#ff786e':level?'#62e2bf':'#abaeb5'
    ctx.fillRect(x,(h-bar)/2,1,bar)
  }
}
function trackMarks(c){
  const track=c.tracking
  if(!track?.path?.length||!c.len)return ''
  const path=track.path.filter(p=>p.at>=c.off&&p.at<c.off+c.len)
  if(!path.length)return ''
  const cuts=(track.cuts||[]).filter(f=>f>c.off&&f<c.off+c.len)
  return trackingSegments(path,cuts).map(segment=>{
    const left=100*(segment.start-c.off)/c.len
    const width=Math.max(.6,100*(segment.end-segment.start+(segment.status==='cut'?1:6))/c.len)
    const label=segment.status==='cut'?'Scene change at '+frameText(segment.start):
      (segment.status==='tracked'?'Tracked ':'Lost ')+frameText(segment.start)+
      (segment.end!==segment.start?'–'+frameText(segment.end):'')
    return `<b class="trackMark ${segment.status}" style="left:${left}%;width:${width}%" title="${label}"></b>`
  }).join('')
}
const waves=[]
export function refreshWaves(p){
  const levels=trackLevels(p)
  for(const {ctx,values,t,c} of waves)paintWave(ctx,values,levels.get(t)*c.volume)
}
function strip(el,c,t,p){
  if(c.kind==='text')return
  const a=media.get(c.src),w=clamp(Math.ceil(el.offsetWidth),1,2200)
  if(canUseAudio(p,c)){
    const slice=a.audio?null:a.interviewAudio,buffer=a.audio||slice?.buffer
    if(buffer&&(!slice||slice.start<=c.off&&slice.end>=c.off+c.len)){
      const wave=canvas(w,c.kind==='audio'?34:12)
      wave.className='clipWave'
      el.prepend(wave)
      const values=peaks(buffer,c.off-(slice?.start||0),c.len,w)
      waves.push({ctx:wave.getContext('2d'),values,t,c})
    }
  }
  if(c.kind!=='audio'){
    const film=canvas(w,34),ctx=film.getContext('2d')
    let im=thumb(a)
    if(c.design){
      if(!thumbCache.has(c.design)){
        const tile=canvas(112,64)
        renderModel(tile.getContext('2d'),112,64,0,c,true)
        thumbCache.set(c.design,tile)
      }
      im=thumbCache.get(c.design)
    }
    if(im)for(let x=0;x<w;x+=61)ctx.drawImage(im,x,0,60,34)
    el.prepend(film)
  }
}
let length=0,scale=1,head=126
export function needle(api){
  const n=$('needle')
  if(!n)return
  const x=head+api.f*scale
  n.style.left=x+'px'
  n.hidden=x<$('scroll').scrollLeft+head-1
}
function position(el,c){
  el.style.left=c.start*scale+'px'
  el.style.width=c.len*scale+'px'
}
export function timeline(api){
  const {p,selected,esc}=api
  const box=$('arrange')
  head=parseInt(getComputedStyle(document.documentElement).getPropertyValue('--head'))
  const width=Math.max(130,$('scroll').clientWidth-head)
  length=Math.max(120,Math.ceil(duration(p)*1.06))
  scale=width*Number($('zoom').value)/length
  const step=[1,2,5,10,15,30,60,90,150,300,450,900,1800,3600,9000,18000].find(s=>s*scale>=68)||36000
  box.style.width=head+length*scale+'px'
  box.style.setProperty('--grid',step*scale/2+'px')
  let ticks=''
  for(let i=0;i<length;i+=step)ticks+=`<span class="tick" style="left:${i*scale}px">${step>=30?frameText(i).slice(3,8):frameText(i).slice(3)}</span>`
  box.innerHTML=`<div class="ruler"><div class="trackName muted">Tracks</div><div class="bed">${ticks}</div></div>`+
    p.tracks.map((t,i)=>{
      const btn=(k,hint,on,off)=>`<button data-switch="${k}" aria-pressed="${t[k]}" title="${hint} ${esc(t.name)}">${icon(t[k]?off:on)}</button>`
      return `<div class="track ${t.hidden||t.type==='audio'&&t.muted?'off':''}" data-track="${i}"><div class="trackName"><button class="trackLabel" data-lane="${i}" title="Edit ${esc(t.name)}"><span>${esc(t.name)}</span></button>
        ${t.type==='audio'?'':btn('hidden','Show or hide','eye','hidden')}
        ${t.type==='text'?'':btn('muted','Mute or unmute','sound','mute')}</div>
        <div class="bed">${t.clips.map(c=>`<button class="clip ${c.kind} ${selected?.id===c.id||c.group&&c.group===selected?.group?'selected':''}" data-id="${esc(c.id)}" ${c.group?'data-group="'+esc(c.group)+'"':''} title="${esc(c.name)}"><i data-trim="in"></i><span>${esc(c.name)}</span>${trackMarks(c)}${c.keys.filter(k=>k.at>=c.off&&k.at<c.off+c.len).map(k=>`<b class="diamond" style="left:${100*(k.at-c.off)/c.len}%"></b>`).join('')}<i data-trim="out"></i></button>`).join('')}</div></div>`
    }).join('')+'<div id="needle"></div>'
  if(p.editRange){
    const mark=document.createElement('div'),[first,last]=p.editRange
    mark.id='rangeMark'
    mark.setAttribute('aria-label','Marked '+frameText(first)+' to '+frameText(last))
    mark.style.left=head+clamp(first,0,duration(p)-1)*scale+'px'
    mark.style.width=Math.max(2,(Math.min(duration(p),last)-first)*scale)+'px'
    box.append(mark)
  }
  const clips=box.querySelectorAll('.clip')
  const list=p.tracks.flatMap(t=>t.clips)
  clips.forEach((el,i)=>position(el,list[i]))
  waves.length=0
  let i=0
  for(const t of p.tracks)for(const c of t.clips)strip(clips[i++],c,t,p)
  refreshWaves(p)
  needle(api)
}
export function drag(event,move,done=()=>{}){
  const up=e=>{
    document.removeEventListener('pointermove',move)
    document.removeEventListener('pointerup',up)
    document.removeEventListener('pointercancel',up)
    done(e)
  }
  document.addEventListener('pointermove',move)
  document.addEventListener('pointerup',up)
  document.addEventListener('pointercancel',up)
}
export function wireTimeline(api){
  $('zoom').oninput=()=>timeline(api)
  $('fit').onclick=()=>{$('zoom').value=1;timeline(api)}
  $('scroll').onscroll=()=>needle(api)
  $('arrange').onclick=e=>{
    const label=e.target.closest('[data-lane]')
    if(label)return api.layer(+label.dataset.lane)
    const sw=e.target.closest('[data-switch]')
    if(!sw)return
    const t=api.p.tracks[sw.closest('.track').dataset.track],k=sw.dataset.switch
    api.commit(()=>t[k]=!t[k])
  }
  $('arrange').onpointerdown=e=>{
    const el=e.target.closest('.clip'),bed=e.target.closest('.bed')
    if(!bed||e.button!==0)return
    e.preventDefault();api.pause()
    const frame=x=>Math.round((x-bed.getBoundingClientRect().left)/scale)
    if(!el){
      const seek=ev=>api.seek(frame(ev.clientX))
      seek(e);drag(e,seek);return
    }
    const id=el.dataset.id,trim=e.target.dataset.trim
    api.select(id)
    const t=track(api.p,id),c=api.selected,orig={...c}
    const anchor=e.clientX
    const linked=c.group&&!trim
    const elements=linked&&new Map([...$('arrange').querySelectorAll('[data-group]')].map(node=>[node.dataset.id,node]))
    const members=linked&&groupMembers(api.p,c)
    let next=t,proposal={...c},moved=false,plan
    drag(e,ev=>{
      const dx=ev.clientX-anchor
      if(!moved&&Math.abs(dx)<3&&Math.abs(ev.clientY-e.clientY)<6)return
      moved=true
      let d=Math.round(dx/scale),to=t
      if(linked){
        plan=planGroupMove(api.p,id,d)
        for(const member of members){
          const node=elements.get(member.id)
          if(node)position(node,{start:member.start+(plan?.delta||0),len:member.len})
        }
        return
      }
      const q={...orig}
      if(trim==='in'){
        d=clamp(d,-Math.min(c.off,c.start),c.len-1)
        q.start+=d;q.off+=d;q.len-=d
      }else if(trim==='out')q.len=clamp(q.len+d,1,c.max-c.off)
      else{
        const target=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.track')
        if(target&&api.p.tracks[target.dataset.track].type===t.type)to=api.p.tracks[target.dataset.track]
        q.start=Math.max(0,c.start+d)
      }
      if(!fit(to,q))return
      next=to;proposal=q
      const bed=$('arrange').querySelectorAll('.track .bed')[api.p.tracks.indexOf(to)]
      if(el.parentNode!==bed)bed.append(el)
      position(el,q)
    },ev=>{
      if(ev.type==='pointercancel')return timeline(api)
      if(linked&&moved){
        if(plan?.delta)api.commit(plan.apply)
        else if(!plan)api.notify('Move blocked. Check every grouped track for available space.')
        return
      }
      if(moved)api.commit(()=>{
        Object.assign(c,proposal)
        if(t!==next){t.clips=t.clips.filter(x=>x!==c);next.clips.push(c)}
        next.clips.sort((a,b)=>a.start-b.start)
        syncSourceRanges(api.p)
      })
      else api.seek(clamp(frame(anchor),c.start,end(c)-1))
    })
  }
  $('arrange').ondblclick=e=>{if(e.target.closest('.clip'))$('inspector').hidden=false}
  $('divider').onpointerdown=e=>{
    e.preventDefault()
    drag(e,ev=>document.documentElement.style.setProperty('--timeline',clamp(innerHeight-ev.clientY,135,innerHeight-230)+'px'))
  }
  new ResizeObserver(()=>timeline(api)).observe($('scroll'))
}
