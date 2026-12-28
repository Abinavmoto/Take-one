// Integer frame coordinates throughout. Source offsets (including motion keys)
// survive every split and ripple edit, so trimming never changes animation speed.
export const FPS=30, clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
export const uid=()=>crypto.randomUUID()
export const frameText=f=>[Math.floor(f/108000),Math.floor(f/1800)%60,Math.floor(f/30)%60,f%30].map(x=>String(x).padStart(2,'0')).join(':')
export const end=c=>c.start+c.len
export const all=p=>p.tracks.flatMap(t=>t.clips)
export const duration=p=>Math.max(1,...all(p).map(end))
export const track=(p,id)=>p.tracks.find(t=>t.clips.some(c=>c.id===id))
export const clip=(p,id)=>all(p).find(c=>c.id===id)
export const active=(c,f)=>c.start<=f&&f<end(c)
export const source=(c,f)=>c.off+f-c.start
export function make(kind,name,start,len,props={}){
  return {id:uid(),kind,name,start,len,off:0,max:108000,volume:1,opacity:1,scale:1,x:0,y:0,brightness:1,contrast:1,saturation:1,fade:0,keys:[],...props}
}
export function lane(name,type){return {id:uid(),type,name,muted:false,hidden:false,clips:[]}}
export function project(demo=true){
  const tracks=[lane('Captions','text'),lane('Overlay','picture'),lane('Picture','picture'),lane('Voice','audio'),lane('Sound','audio')]
  if(demo){
    const titles=[['The crank','rotates.'],['The rod','transfers force.'],['The piston','slides.'],['One turn,','two strokes.']]
    tracks[0].clips=titles.map(([a,b],i)=>make('text',a+' '+b,i*90,90,{highlight:b,color:'#ff594d',size:52,y:35}))
    tracks[2].clips=[make('model','Slider–crank',0,360,{...modelDefaults,backdrop:'studio',keys:[{at:0,orbit:-24,tilt:17,zoom:1,explode:0},{at:150,orbit:18,tilt:7,zoom:1.13,explode:0},{at:235,orbit:25,tilt:13,zoom:1,explode:.48},{at:359,orbit:-24,tilt:17,zoom:1,explode:0}]})]
  }
  return {version:1,name:demo?'Slider–crank':'Untitled edit',tracks,tall:false}
}
export const modelDefaults={orbit:-20,tilt:14,zoom:1,speed:.35,radius:36,rod:130,rotation:0,explode:0,color:'#e64430',backdrop:'none'}
export const animatable=['x','y','scale','opacity','orbit','tilt','zoom','explode','rotation']
export function evaluated(c,f){
  if(!c.keys.length)return c
  const at=source(c,f),q={...c}
  for(const k of animatable){
    let a,b
    for(const key of c.keys){
      if(key[k]===undefined)continue
      if(key.at<=at)a=key
      if(key.at>=at){b=key;break}
    }
    if(a&&b&&a!==b){const u=(at-a.at)/(b.at-a.at);q[k]=a[k]+(b[k]-a[k])*u*u*(3-2*u)}
    else if(a||b)q[k]=(a||b)[k]
  }
  return q
}
export function keyframe(c,f,patch={}){
  const atFrame=clamp(f,c.start,end(c)-1)
  const at=source(c,atFrame)
  const values=evaluated(c,atFrame)
  let key=c.keys.find(k=>k.at===at)
  if(!key){
    key={at}
    for(const prop of animatable)if(values[prop]!==undefined)key[prop]=values[prop]
    c.keys.push(key);c.keys.sort((a,b)=>a.at-b.at)
  }
  Object.assign(key,patch)
}
export function fit(t,c){
  return [c.start,c.off,c.len,c.max].every(Number.isInteger) && c.start>=0 && c.off>=0 && c.len>=1 && c.len+c.off<=c.max && end(c)<=108000 &&
    !t.clips.some(a=>a.id!==c.id&&a.start<end(c)&&end(a)>c.start)
}
export function insert(p,c,laneId){
  const t=p.tracks.find(t=>t.id===laneId)
  if(!fit(t,c))return false
  t.clips.push(c);t.clips.sort((a,b)=>a.start-b.start);return true
}
// The active view always lives on the clips, so rendering, autosave and
// undo need no special cases. Store the other layout by clip ID. Preserve
// the older interview draft location and its original x/y/scale format.
const frameFields=['x','y','scale','fit','inset','size','focus','keys','orbit','tilt','zoom']
const calloutOf=c=>{
  const m=c.motion
  if(!m||!['arrow','measure'].includes(m.kind))return
  return {targetX:m.targetX,targetY:m.targetY,endX:m.endX,endY:m.endY,labelX:m.labelX,labelY:m.labelY}
}
const frameOf=c=>{
  const frame=structuredClone(Object.fromEntries(frameFields.filter(k=>c[k]!==undefined).map(k=>[k,c[k]])))
  const callout=calloutOf(c)
  if(callout)frame.callout=callout
  return frame
}
const views=p=>(p.interview||p).framing??={}
export function hasSavedView(p,tall){
  const saved=views(p)[tall?'tall':'wide']
  return !!(saved&&Object.keys(saved).length)
}
function restoreCallout(c,next){
  if(!next?.callout||!c.motion)return
  for(const key of ['targetX','targetY','endX','endY','labelX','labelY']){
    if(next.callout[key]!==undefined)c.motion[key]=next.callout[key]
  }
}
export function copyToOtherView(p,c){
  if(c.kind==='audio')return
  const target=views(p)[p.tall?'wide':'tall']??={}
  target[c.id]=frameOf(c)
}
export function changeView(p,tall){
  if(p.tall===tall)return
  const saved=views(p),target=tall?'tall':'wide'
  const current=saved[p.tall?'tall':'wide']={}
  for(const c of all(p)){
    if(c.kind==='audio')continue
    current[c.id]=frameOf(c)
    const next=saved[target]?.[c.id]
    // The first switch inherits existing framing, including animation.
    if(!next||![next.x,next.y,next.scale].every(Number.isFinite))continue
    if(Array.isArray(next.keys)){
      for(const key of frameFields){
        if(Object.hasOwn(next,key))c[key]=next[key]
        else delete c[key]
      }
    }else Object.assign(c,{x:next.x,y:next.y,scale:next.scale})
    restoreCallout(c,next)
  }
  delete saved[target]
  p.tall=tall
}
export function copySavedFraming(p,id,other){
  for(const view of Object.values((p.interview||p).framing||{})){
    if(view[id])view[other]=structuredClone(view[id])
  }
}
export function groupMembers(p,c){
  if(!c)return []
  return c.group?all(p).filter(member=>member.group===c.group):[c]
}
export function syncSourceRanges(p){
  if(p.shortSource)p.shortSource.ranges=all(p).filter(c=>c.src===p.shortSource.src)
    .sort((a,b)=>a.start-b.start).map(c=>[c.off,c.off+c.len])
}
function ungroupSingles(clips){
  const counts=new Map()
  for(const c of clips)if(c.group)counts.set(c.group,(counts.get(c.group)||0)+1)
  for(const c of clips)if(counts.get(c.group)===1)delete c.group
}
export function split(p,id,f){
  const selected=clip(p,id)
  if(!selected||!Number.isInteger(f)||f<=selected.start||f>=end(selected))return null
  // Members entirely before/after the cut stay on that side. Split only
  // crossing members and let each side move independently afterwards.
  const members=groupMembers(p,selected),rightGroup=selected.group&&uid(),pieces=[]
  let rightId
  for(const c of members){
    if(c.start>=f){c.group=rightGroup;continue}
    if(end(c)<=f)continue
    const other={...structuredClone(c),id:uid(),start:f,len:end(c)-f,off:source(c,f)}
    if(rightGroup)other.group=rightGroup
    c.len=f-c.start
    insert(p,other,track(p,c.id).id)
    copySavedFraming(p,c.id,other.id)
    pieces.push(other)
    if(c===selected)rightId=other.id
  }
  if(rightGroup)ungroupSingles([...members,...pieces])
  syncSourceRanges(p)
  return rightId
}
export function cutRanges(p,keep){
  // Remap each saved aspect's crop to the new clip IDs. Without this,
  // removing a pause loses all framing work on the other output view.
  const framing=(p.interview||p).framing
  const views=Object.entries(framing||{}).map(([key,old])=>({key,old,next:{}}))
  for(const t of p.tracks){
    let at=0
    const clips=[]
    for(const [a,b] of keep){
      if(!(b>a))continue
      for(const c of t.clips){
        const from=Math.max(a,c.start),to=Math.min(b,end(c))
        if(to>from){
          const piece={...structuredClone(c),id:uid(),start:at+from-a,len:to-from,off:source(c,from)}
          clips.push(piece)
          for(const {old,next} of views)if(old[c.id])next[piece.id]=structuredClone(old[c.id])
        }
      }
      at+=b-a
    }
    t.clips=clips
  }
  for(const {key,next} of views)framing[key]=next
  ungroupSingles(all(p))
  syncSourceRanges(p)
}
// Suggest cuts inside the selected clip only. Ranges are in timeline frames.
export function speechPlan(p,c,segments,pad=4){
  const keep=[]
  for(const s of segments){
    const a=clamp(Math.floor(s.start*FPS)-pad-c.off,0,c.len)
    const b=clamp(Math.ceil(s.end*FPS)+pad-c.off,0,c.len)
    if(b<=a)continue
    if(keep.length&&a+c.start-keep.at(-1)[1]<6)keep.at(-1)[1]=Math.max(keep.at(-1)[1],b+c.start)
    else keep.push([a+c.start,b+c.start])
  }
  if(!keep.length)return []
  if(c.start)keep.unshift([0,c.start])
  if(end(c)<duration(p))keep.push([end(c),duration(p)])
  return keep
}
export function subtitles(p){
  const time=f=>new Date(Math.round(f*1000/FPS)).toISOString().slice(11,23).replace('.',',')
  // SRT carries one stream. Stack simultaneous caption layers in display
  // order and split the output wherever a visible cue begins or ends.
  const events=[]
  for(const t of p.tracks)if(t.type==='text'&&!t.hidden){
    for(const c of t.clips)if(c.name.trim()&&(!c.motion||c.motion.kind==='title'&&!c.motion.decorative)){
      events.push([c.start,t,c],[end(c),t,null])
    }
  }
  events.sort((a,b)=>a[0]-b[0]||Number(!!a[2])-Number(!!b[2]))
  const live=new Map(),result=[]
  let prev=0
  for(const [at,t,c] of events){
    if(at>prev&&live.size){
      const lines=p.tracks.filter(t=>live.has(t)).map(t=>live.get(t).name.trim().replace(/\n\s*\n/g,'\n'))
      result.push((result.length+1)+'\n'+time(prev)+' --> '+time(at)+'\n'+lines.join('\n')+'\n')
    }
    if(c)live.set(t,c)
    else live.delete(t)
    prev=at
  }
  return result.join('\n')
}
// Plain scripts become caption cards. Prefer one card per non-empty line;
// a single paragraph is split on sentence endings. Timing is weighted by
// reading speed and scaled to `span` seconds when the timeline already has
// a length, otherwise the natural reading time is used.
export function scriptLines(text){
  const body=String(text||'').replace(/^\uFEFF/,'').replaceAll('\r','').trim()
  if(!body)throw Error('The script is empty.')
  let lines=body.split('\n').map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean)
  if(lines.length===1){
    const sentences=lines[0].match(/[^.!?…]+[.!?…]+["'”’)]*|[^.!?…]+$/g)
    if(sentences&&sentences.length>1)lines=sentences.map(s=>s.trim()).filter(Boolean)
  }
  if(!lines.length)throw Error('The script is empty.')
  if(lines.length>2000)throw Error('Use a shorter script, up to 2000 caption lines.')
  if(lines.some(s=>s.length>500))throw Error('Keep each caption line under 500 characters.')
  return lines
}
export function parseScript(text,{start=0,span=0,limit=108000}={}){
  const lines=scriptLines(text)
  const weights=lines.map(line=>Math.max(1.6,line.split(/\s+/).filter(Boolean).length/2.5))
  const natural=weights.reduce((n,w)=>n+w,0)
  const total=span>0?span:natural
  const frames=Math.max(lines.length,Math.round(total*FPS))
  let used=0
  const cues=lines.map((line,i)=>{
    const share=i===lines.length-1?frames-used:Math.max(1,Math.round(frames*weights[i]/natural))
    const cueStart=start+used
    used+=share
    return make('text',line,cueStart,share,{size:52,y:35,highlight:'',color:'#ff594d'})
  })
  if(start<0||cues.some((c,i)=>c.len<1||end(c)>limit||(i&&c.start<end(cues[i-1]))))
    throw Error('The script does not fit on the timeline.')
  return cues
}
export function parseSRT(text,limit=108000){
  const frames=s=>{const [h,m,n,ms]=s.split(/[:,.]/).map(Number);if(m>59||n>59)throw Error('Invalid subtitle time.');return Math.round((h*3600+m*60+n+ms/1000)*FPS)}
  const cues=text.trim().replaceAll('\r','').split(/\n\s*\n/).map(block=>{
    const match=block.match(/^(?:\d+\n)?(\d\d:\d\d:\d\d[.,]\d{3})\s*-->\s*(\d\d:\d\d:\d\d[.,]\d{3})[^\n]*\n([\s\S]+)$/)
    if(!match)throw Error('Choose a timed SRT file.')
    const start=frames(match[1]),len=frames(match[2])-start
    return make('text',match[3].trim(),start,len,{size:52,y:35,highlight:'',color:'#ff594d'})
  })
  if(cues.some((c,i)=>c.len<1||end(c)>limit||(i&&end(cues[i-1])>c.start)))throw Error('Use non-overlapping cues in time order within the allowed duration.')
  return cues
}
