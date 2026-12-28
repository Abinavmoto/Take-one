import {media} from './media.js'
import {FPS,clamp} from './edit.js'
import {detectSpeech} from './autoedit.js'
import {loadScorer} from './score.js'

const unit=x=>clamp(Math.round(x*1000),0,1000)
const cancelled=()=>new DOMException('Analysis stopped.','AbortError')
function check(signal){
  if(signal?.aborted)throw cancelled()
}

// Define scene novelty between windows, but measure movement *inside* one
// window. A cut between two stationary scenes should not win an action search.
export function pictureStats(a,b,previous,width,height){
  const n=width*height
  let detail=0,motion=0,exposure=0,change=0,xSum=0,ySum=0,weight=0
  for(let i=0;i<n;i++){
    const x=i%width,y=Math.floor(i/width),v=a[i]
    const dx=x?Math.abs(a[i-1]-v):0,dy=y?Math.abs(a[i-width]-v):0
    const edge=Math.max(0,Math.min(110,dx+dy)-6)
    const delta=b?Math.max(0,Math.abs(v-b[i])-6):0
    // Ignore codec noise. Broad changes in illumination have less weight
    // than local edges and movement when choosing a crop centre.
    const w=edge+Math.min(100,delta)*1.6
    weight+=w
    xSum+=w*(x+.5)
    ySum+=w*(y+.5)
    detail+=edge
    motion+=delta
    exposure+=Math.min(1,v/46,(255-v)/36)
    if(previous)change+=Math.abs(v-previous[i])
  }
  return {
    focusX:weight>n*.4?clamp(xSum/weight/width,.05,.95):.5,
    focusY:weight>n*.4?clamp(ySum/weight/height,.05,.95):.5,
    detail:unit(detail/n/32),motion:unit(motion/n/44),
    exposure:unit(exposure/n),change:unit(change/n/85)
  }
}

// A separate decoder keeps the editor playhead and any exported readers intact.
function waitFor(video,event,signal,begin){
  check(signal)
  return new Promise((resolve,reject)=>{
    const done=err=>{
      clearTimeout(timer)
      video.removeEventListener(event,ok)
      video.removeEventListener('error',fail)
      signal?.removeEventListener('abort',abort)
      if(err)reject(err)
      else resolve()
    }
    const ok=()=>done(),fail=()=>done(Error('Could not decode video.')),abort=()=>done(cancelled())
    const timer=setTimeout(fail,3500)
    video.addEventListener(event,ok)
    video.addEventListener('error',fail)
    signal?.addEventListener('abort',abort,{once:true})
    try{begin()}catch(e){done(e)}
  })
}

async function scan(asset,windows,signal,report){
  const video=asset.kind==='video'?document.createElement('video'):null
  const url=video?URL.createObjectURL(asset.blob):null
  try{
    if(video){
      video.playsInline=true
      video.muted=true
      video.preload='auto'
      await waitFor(video,'loadeddata',signal,()=>{video.src=url})
    }
    const source=video||asset.image
    const canvas=document.createElement('canvas')
    const w=canvas.width=64,h=canvas.height=36
    const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false})
    if(!ctx)throw Error('No frame reader.')
    async function read(frame){
      check(signal)
      if(video){
        const end=asset.tail??video.duration
        const t=Number.isFinite(end)?Math.min(frame/FPS,Math.max(0,end-.001)):frame/FPS
        if(Math.abs(video.currentTime-t)>.001)
          await waitFor(video,'seeked',signal,()=>{video.currentTime=t})
      }
      check(signal)
      ctx.drawImage(source,0,0,w,h)
      const rgba=ctx.getImageData(0,0,w,h).data
      const luma=new Uint8Array(w*h)
      for(let i=0,j=0;i<luma.length;i++,j+=4)
        luma[i]=(54*rgba[j]+183*rgba[j+1]+19*rgba[j+2])>>8
      return luma
    }
    const deadline=performance.now()+6000
    let prev
    for(const [i,window] of windows.entries()){
      check(signal)
      if(i&&performance.now()>deadline)throw Error('Analysis time limit.')
      report('Sampling picture '+(i+1)+' of '+windows.length)
      const at=window.start
      const a=await read(at)
      if(i===0||i===Math.floor(windows.length/2)){
        const thumb=document.createElement('canvas')
        thumb.width=224;thumb.height=126
        thumb.getContext('2d').drawImage(source,0,0,224,126)
        window.thumb=thumb
      }
      const b=video&&window.end>at+1?await read(Math.min(at+8,window.end-1)):null
      window.stats=pictureStats(a,b,prev,w,h)
      prev=b||a
    }
  }finally{
    if(video){
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
  }
}

export function speechFrames(segments,len){
  const ranges=[]
  for(const {start,end} of segments){
    const a=Math.max(0,Math.floor(start*FPS)),b=Math.min(len,Math.ceil(end*FPS))
    if(!(b>a))continue
    const last=ranges.at(-1)
    if(last&&a<=last[1])last[1]=Math.max(last[1],b)
    else ranges.push([a,b])
  }
  return ranges
}

export async function analyzeSources(ids,{mode=0,signal,progress=()=>{}}={}){
  check(signal)
  const inputs=Array.from(ids),results=[]
  if(!inputs.length)return results
  const score=await loadScorer()
  const videos=inputs.filter(id=>media.get(id)?.kind==='video').length
  const cap=clamp(Math.floor(80/Math.max(1,videos)),1,24)
  for(const [i,id] of inputs.entries()){
    check(signal)
    const asset=media.get(id)
    const row={id,windows:[],speech:[]}
    results.push(row)
    if(!asset||!Number.isInteger(asset.len)||asset.len<1){
      row.warning='Source is unavailable.'
      continue
    }
    const report=s=>progress('Source '+(i+1)+' of '+inputs.length+' · '+s)
    const warnings=[]
    if(asset.audio){
      report('Finding speech')
      try{
        const {segments}=await detectSpeech(asset.audio,{signal,onProgress:t=>report('Finding speech '+Math.round(t*100)+'%')})
        row.speech=speechFrames(segments,asset.len)
      }catch(e){
        if(e.name==='AbortError')throw e
        warnings.push('Speech detection unavailable. Keep the original audio.')
      }
    }
    check(signal)
    const count=asset.kind==='video'?Math.min(cap,Math.ceil(asset.len/(2*FPS))):1
    let windows=Array.from({length:count},(_,k)=>({
      start:Math.floor(k*asset.len/count),end:Math.floor((k+1)*asset.len/count)
    }))
    if(asset.kind==='image'||asset.kind==='video'){
      try{await scan(asset,windows,signal,report)}
      catch(e){
        if(e.name==='AbortError')throw e
        warnings.push('Some frames could not be sampled. Check the proposed shots.')
      }
    }else if(asset.kind==='audio'&&row.speech.length){
      windows=row.speech.map(([start,end])=>({start,end}))
    }
    check(signal)
    for(const {start,end,stats,thumb} of windows){
      let voiced=0
      if(asset.kind==='audio'&&row.speech.length)voiced=end-start
      else for(const [a,b] of row.speech)voiced+=Math.max(0,Math.min(end,b)-Math.max(start,a))
      const {focusX=.5,focusY=.5,detail=0,motion=0,exposure=0,change=0}=stats||{}
      const value=asset.kind==='model'?500:score({
        detail,motion,exposure,change,voice:unit(voiced/(end-start)),mode
      })
      row.windows.push({start,end,...(thumb?{thumb}:{}),focusX,focusY,score:clamp(value,0,1000)})
    }
    if(warnings.length)row.warning=warnings.join(' ')
  }
  return results
}

// Hard picture change in the opening of a short. The talk dry-run cut from
// the host to the speaker about 2.2 s in, so the window is a little over 1.5 s.
export async function openingSceneCut(asset,{start=0,window=75,signal}={}){
  if(!asset||asset.kind!=='video'||!asset.blob)return null
  const last=Math.min(asset.len-1,start+Math.max(8,window))
  if(last<=start)return null
  const video=document.createElement('video')
  const url=URL.createObjectURL(asset.blob)
  try{
    video.playsInline=true
    video.muted=true
    video.preload='auto'
    await waitFor(video,'loadeddata',signal,()=>{video.src=url})
    const canvas=document.createElement('canvas')
    const w=canvas.width=64,h=canvas.height=36
    const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false})
    if(!ctx)return null
    async function read(frame){
      check(signal)
      const end=asset.tail??video.duration
      const t=Number.isFinite(end)?Math.min(frame/FPS,Math.max(0,end-.001)):frame/FPS
      if(Math.abs(video.currentTime-t)>.001)
        await waitFor(video,'seeked',signal,()=>{video.currentTime=t})
      ctx.drawImage(video,0,0,w,h)
      const rgba=ctx.getImageData(0,0,w,h).data
      const luma=new Uint8Array(w*h)
      for(let i=0,j=0;i<luma.length;i++,j+=4)
        luma[i]=(54*rgba[j]+183*rgba[j+1]+19*rgba[j+2])>>8
      return luma
    }
    const mean=(a,b)=>{
      let diff=0
      for(let i=0;i<a.length;i++)diff+=Math.abs(a[i]-b[i])
      return diff/a.length
    }
    const opening=await read(start)
    let prev=opening
    const step=5
    for(let at=start+step;at<=last;at+=step){
      const cur=await read(Math.min(at,last))
      const jump=mean(cur,prev),fromOpen=mean(cur,opening)
      // Hard cuts jump between neighboring samples. A dissolve can stay
      // under that step size while the opening picture still changes.
      if(jump>=14||(fromOpen>=22&&jump>=6)){
        // Keep going until the new shot holds still, so a trim starts
        // after a dissolve rather than in the middle of the blend.
        let settled=Math.min(at,last),hold=cur
        const until=Math.min(asset.len-1,settled+18)
        for(let next=settled+step;next<=until;next+=step){
          const later=await read(next)
          settled=next
          if(mean(later,hold)<3)break
          hold=later
        }
        return settled
      }
      prev=cur
    }
    return null
  }catch(e){
    if(e.name==='AbortError')throw e
    return null
  }finally{
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
