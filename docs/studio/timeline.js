import {renderModel} from './model.js'
import {icon} from './icons.js'
import {active,clamp,fit,duration,frameText,FPS,track,end} from './edit.js'
import {media} from './media.js'
const $=id=>document.getElementById(id)
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const thumbCache=new WeakMap()
export function thumb(a){
  if(!a)return $('thumb').firstChild
  if(thumbCache.has(a))return thumbCache.get(a)
  const el=canvas(112,64),ctx=el.getContext('2d')
  if(a.image||a.video)ctx.drawImage(a.image||a.video,0,0,112,64)
  else if(a.mesh){
    ctx.fillStyle='#ff9b89';ctx.font='bold 26px sans-serif';ctx.fillText('OBJ',30,42)
  }else waveform(ctx,a.audio,0,a.len)
  thumbCache.set(a,el)
  return el
}
function waveform(ctx,a,off,len){
  const {width:w,height:h}=ctx.canvas
  const ch=a.getChannelData(0),s=a.sampleRate/FPS,block=len*s/w
  ctx.fillStyle='#62e2bf'
  for(let x=0;x<w;x++){
    let peak=0
    const i=Math.floor(off*s+x*block)
    for(let j=i;j<Math.min(ch.length,i+block);j+=Math.max(1,Math.floor(block/60)))peak=Math.max(peak,Math.abs(ch[j]))
    const bar=Math.max(1,h*Math.sqrt(peak))
    ctx.fillRect(x,(h-bar)/2,1,bar)
  }
}
function strip(el,c){
  if(c.kind==='text')return
  const a=media.get(c.src),w=clamp(Math.ceil(el.offsetWidth),1,2200)
  const film=canvas(w,34),ctx=film.getContext('2d')
  if(c.kind==='audio')waveform(ctx,a.audio,c.off,c.len)
  else{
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
  }
  el.prepend(film)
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
        <div class="bed">${t.clips.map(c=>`<button class="clip ${c.kind} ${selected?.id===c.id?'selected':''}" data-id="${c.id}" title="${esc(c.name)}"><i data-trim="in"></i><span>${esc(c.name)}</span>${c.keys.filter(k=>k.at>=c.off&&k.at<c.off+c.len).map(k=>`<b class="diamond" style="left:${100*(k.at-c.off)/c.len}%"></b>`).join('')}<i data-trim="out"></i></button>`).join('')}</div></div>`
    }).join('')+'<div id="needle"></div>'
  const clips=box.querySelectorAll('.clip')
  const list=p.tracks.flatMap(t=>t.clips)
  clips.forEach((el,i)=>position(el,list[i]))
  clips.forEach((el,i)=>strip(el,list[i]))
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
    let next=t,proposal={...c},moved=false
    drag(e,ev=>{
      const dx=ev.clientX-anchor
      if(!moved&&Math.abs(dx)<3&&Math.abs(ev.clientY-e.clientY)<6)return
      moved=true
      let d=Math.round(dx/scale),to=t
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
    },()=>{
      if(moved)api.commit(()=>{
        Object.assign(c,proposal)
        if(t!==next){t.clips=t.clips.filter(x=>x!==c);next.clips.push(c)}
        next.clips.sort((a,b)=>a.start-b.start)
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
