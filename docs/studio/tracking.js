/*!
 * The bundled Blood kernel includes an adaptation of Covryn's video tracker.
 * https://github.com/Abinavmoto/Covryn/tree/ce747db498fa3a0000bd3a4bc25974b6de87527c
 *
 * The MIT License (MIT)
 *
 * Copyright (c) 2015 Roger R. Labbe Jr
 * Copyright (c) 2026 FilterPy Rust contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
// Local single-object tracking. Patch search and the Covryn filter run in
// Blood. JS owns the browser reader, extra shot-change checks and the clock.
import {videoPool} from './fast-video.js'
const FPS=30
const backend='Covryn (single target) · Blood/WASM'
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const center=(v,extent)=>clamp(v,extent/2,1-extent/2)
const aborted=()=>new DOMException('Tracking cancelled.','AbortError')
function check(signal){if(signal?.aborted)throw aborted()}

const lumaAt=(px,i)=>(54*px[i]+183*px[i+1]+19*px[i+2])/256

// Combine colour histograms with layout, edges and a downscaled frame
// difference. Similar palettes can hide a wide-to-close reframe from a
// histogram-only test, while ordinary subject motion stays local.
export function shotStats(prev,cur,w,h){
  const n=w*h
  const hist=new Int32Array(24)
  let mad=0,edge=0
  const downW=32,downH=18
  const prevDown=new Float64Array(downW*downH),curDown=new Float64Array(downW*downH)
  const prevCount=new Uint16Array(downW*downH)
  for(let y=0;y<h;y++){
    const dy=Math.min(downH-1,y*downH/h|0)
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4,dx=Math.min(downW-1,x*downW/w|0),bin=dy*downW+dx
      const v=lumaAt(cur,i),a=lumaAt(prev,i)
      mad+=Math.abs(v-a)
      hist[cur[i]>>5]+=1;hist[8+(cur[i+1]>>5)]+=1;hist[16+(cur[i+2]>>5)]+=1
      hist[prev[i]>>5]-=1;hist[8+(prev[i+1]>>5)]-=1;hist[16+(prev[i+2]>>5)]-=1
      if(x){
        edge+=Math.abs((v-lumaAt(cur,i-4))-(a-lumaAt(prev,i-4)))
      }
      if(y){
        const up=i-w*4
        edge+=Math.abs((v-lumaAt(cur,up))-(a-lumaAt(prev,up)))
      }
      prevDown[bin]+=a;curDown[bin]+=v;prevCount[bin]++
    }
  }
  let histDist=0
  for(let i=0;i<24;i++)histDist+=Math.abs(hist[i])
  histDist/=6*n
  let meanA=0,meanB=0
  for(let i=0;i<prevDown.length;i++){
    const c=prevCount[i]||1
    prevDown[i]/=c;curDown[i]/=c
    meanA+=prevDown[i];meanB+=curDown[i]
  }
  meanA/=prevDown.length;meanB/=curDown.length
  let num=0,da=0,db=0,dsad=0
  for(let i=0;i<prevDown.length;i++){
    const a=prevDown[i]-meanA,b=curDown[i]-meanB
    num+=a*b;da+=a*a;db+=b*b
    dsad+=Math.abs(prevDown[i]-curDown[i])
  }
  const corr=num/Math.sqrt(da*db+1e-9)
  const cols=8,rows=6
  let changed=0
  for(let j=0;j<rows;j++){
    for(let k=0;k<cols;k++){
      const x0=k*w/cols|0,x1=(k+1)*w/cols|0,y0=j*h/rows|0,y1=(j+1)*h/rows|0
      let tile=0,count=0
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        tile+=Math.abs(lumaAt(cur,(y*w+x)*4)-lumaAt(prev,(y*w+x)*4))
        count++
      }
      if(count&&tile/count>18)changed++
    }
  }
  return {mad:mad/n,hist:histDist,corr,dsad:dsad/prevDown.length,edge:edge/n,blocks:changed/(cols*rows)}
}

export function shotChange(prev,cur,w,h){
  const s=shotStats(prev,cur,w,h)
  return (s.mad>24&&s.blocks>.55&&s.corr<.78)||
    (s.mad>22&&s.hist>.16&&s.blocks>.58)||
    (s.dsad>20&&s.corr<.62&&s.blocks>.6)||
    (s.edge>16&&s.blocks>.7&&s.corr<.7)
}

export function trackingSegments(path,cuts=[]){
  const marks=new Set(cuts),segments=[]
  let current=null
  const flush=()=>{if(current){segments.push(current);current=null}}
  for(const point of path){
    if(marks.has(point.at)){
      flush()
      segments.push({start:point.at,end:point.at,status:'cut'})
      continue
    }
    const status=point.confidence>=.2?'tracked':'lost'
    if(!current||current.status!==status){
      flush()
      current={start:point.at,end:point.at,status}
    }else current.end=point.at
  }
  flush()
  return segments
}

export async function createTracker(w,h,seed=null,bytes=null){
  if(![w,h].every(x=>Number.isInteger(x)&&x>=48&&x<=256))throw RangeError('Unsupported tracking resolution.')
  if(seed&&(![seed.x,seed.y,seed.w,seed.h].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!seed.w||!seed.h))
    throw RangeError('Select a region within the source.')
  if(!bytes){
    const response=await fetch(new URL('./blood-tracking.wasm',import.meta.url))
    if(!response.ok)throw Error('Tracking kernel unavailable.')
    bytes=await response.arrayBuffer()
  }
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  e.__wasm_call_ctors?.()
  const alloc=n=>e.blood_alloc(n,16)>>>0
  const n=w*h,rgba=alloc(4*n),template=alloc(2*n),original=seed?alloc(2*n):0
  let prev=alloc(2*n),cur=alloc(2*n)
  const pState=alloc(12*8),pDetect=alloc(5*8),pBox=alloc(6*8),pFocus=alloc(3*8)
  const memory=e.memory.buffer
  const s=new Float64Array(memory,pState,12),z=new Float64Array(memory,pDetect,5)
  const box=new Float64Array(memory,pBox,6),focus=new Float64Array(memory,pFocus,3)
  const input=new Uint8Array(memory,rgba,4*n),reference=new Uint8Array(memory,template,2*n)
  s.fill(0)
  const scale=(Math.max(w,h)/416)**2
  const cuts=[],path=[]
  let last=-1,tx=0,ty=0,seedX,seedY,ended=false
  let prevPixels=null,lastCut=-1e9,lastScore=0
  function match(buffer,fromX,fromY,toX,toY,width,height){
    box.set([fromX,fromY,Math.round(toX),Math.round(toY),width,height])
    if(e.tracking_match(cur,2*n,buffer,2*n,pBox,6,w,h))throw Error('Invalid tracking window.')
    z.set([box[0],box[1],width,height,box[2]])
  }
  function step(pixels,at){
    if(!Number.isSafeInteger(at)||at<0||at<=last||pixels.length!==n*4)throw RangeError('Invalid tracking frame.')
    input.set(pixels)
    const result=e.tracking_describe(rgba,4*n,prev,2*n,cur,2*n,pFocus,3,w,h)
    if(result>1)throw Error('Invalid analysis frame.')
    const stats=last>=0&&prevPixels?shotStats(prevPixels,pixels,w,h):null
    const visual=!!stats&&(
      (stats.mad>24&&stats.blocks>.55&&stats.corr<.78)||
      (stats.mad>22&&stats.hist>.16&&stats.blocks>.58)||
      (stats.dsad>20&&stats.corr<.62&&stats.blocks>.6)||
      (stats.edge>16&&stats.blocks>.7&&stats.corr<.7)
    )
    const recent=at-lastCut<48
    const wasmCut=last>=0&&result===1
    const cut=wasmCut||(visual&&!recent),dt=last<0?0:(at-last)/FPS
    if(cut){
      cuts.push(at)
      lastCut=at
      s.fill(0)
      if(seed)ended=true
    }
    if(!ended){
      const lostSeed=seed&&last>=0&&s[10]===0
      if(s[10]===0&&!lostSeed){
        const bw=seed?seed.w:.24,bh=seed?seed.h:.32
        z.set([Math.round(w*center(seed?.x??focus[0]/w,bw)),
               Math.round(h*center(seed?.y??focus[1]/h,bh)),bw*w,bh*h,
               seed?1:clamp(focus[2]/5,0,1)])
        if(seed){
          seedX=z[0];seedY=z[1]
          new Uint8Array(memory,original,2*n).set(new Uint8Array(memory,cur,2*n))
        }
      }else if(!lostSeed){
        match(template,tx,ty,s[0]+s[1]*dt,s[2]+s[3]*dt,s[4],s[5])
      }
      let state=lostSeed?0:e.tracking_covryn(pState,12,pDetect,5,dt,scale,dt?1/dt:FPS)
      // The motion estimate can drift during an occlusion. A close match
      // to the original selection near the last trusted observation may
      // start a fresh filter, even after expiry. Never retry past a cut.
      if(seed&&last>=0&&state===1){
        s.fill(0)
        state=0
      }
      if(seed&&(state===0||state===3)){
        match(original,seedX,seedY,tx,ty,seed.w*w,seed.h*h)
        if(z[4]>=.80){
          s.fill(0)
          state=e.tracking_covryn(pState,12,pDetect,5,0,scale,FPS)
        }
      }
      if(state===4)throw Error('Invalid tracking measurement.')
      if(state===1||state===2){
        if(state===1||z[4]>=.55){
          reference.set(new Uint8Array(memory,cur,2*n))
          tx=z[0];ty=z[1]
        }
      }else{
        z[4]=0
      }
    }
    // A boxed target that was matching well and then collapses, together
    // with a layout jump, is treated as a shot change so later samples
    // are not filled with a drifted box.
    if(seed&&!ended&&stats&&lastScore>=.5&&z[4]<.2&&!recent&&
       stats.blocks>.5&&(stats.mad>20||stats.corr<.85)){
      cuts.push(at)
      lastCut=at
      ended=true
      s.fill(0)
      z[4]=0
    }
    const width=s[10]?s[4]/w:z[2]/w,height=s[10]?s[5]/h:z[3]/h
    const point={at,x:center((s[10]?s[0]:z[0])/w,width),y:center((s[10]?s[2]:z[1])/h,height),
                 w:width,h:height,confidence:ended?0:z[4]}
    path.push(point)
    last=at
    lastScore=point.confidence
    prevPixels=pixels.slice()
    const old=prev
    prev=cur
    cur=old
    return point
  }
  return {step,path,cuts,backend}
}

function waitFor(video,event,signal,begin){
  check(signal)
  return new Promise((resolve,reject)=>{
    function done(error){
      clearTimeout(timer)
      video.removeEventListener(event,ok)
      video.removeEventListener('error',fail)
      signal?.removeEventListener('abort',cancel)
      if(error)reject(error)
      else resolve()
    }
    const ok=()=>done(),fail=()=>done(Error('Could not read a video frame for tracking.')),cancel=()=>done(aborted())
    const timer=setTimeout(fail,12000)
    video.addEventListener(event,ok)
    video.addEventListener('error',fail)
    signal?.addEventListener('abort',cancel,{once:true})
    try{begin()}catch(err){done(err)}
  })
}

export async function trackSource(asset,{start=0,len=asset.len,seed=null,signal,progress=()=>{}}={}){
  check(signal)
  if(asset.kind!=='video'||!asset.blob)throw Error('Select a video to track.')
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(len)||start<0||len<=0||start>=asset.len)
    throw RangeError('Select a valid range of source frames.')
  const last=Math.min(start+len,asset.len)-1
  const stride=Math.max(6,Math.ceil((last-start)/300))
  const video=document.createElement('video')
  const url=URL.createObjectURL(asset.blob)
  const pool=videoPool()
  try{
    video.playsInline=true
    video.muted=true
    video.preload='auto'
    await waitFor(video,'loadeddata',signal,()=>{video.src=url})
    const canvas=document.createElement('canvas')
    const ratio=192/Math.max(video.videoWidth,video.videoHeight)
    const w=canvas.width=Math.max(48,Math.round(video.videoWidth*ratio))
    const h=canvas.height=Math.max(48,Math.round(video.videoHeight*ratio))
    const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false})
    if(!ctx)throw Error('No frame reader.')
    const tracker=await createTracker(w,h,seed)
    const end=asset.tail??video.duration
    const timeOf=at=>Math.min((at+.05)/FPS,Number.isFinite(end)?Math.max(0,end-.001):Infinity)
    const pixels=ctx.createImageData(w,h)
    let playing=false,drawn=false
    const seekTo=async at=>{
      const frame=await pool.get(asset,at)
      check(signal)
      if(frame)return frame
      const t=timeOf(at)
      if(Math.abs(video.currentTime-t)>.002)
        await waitFor(video,'seeked',signal,()=>{video.currentTime=t})
      return video
    }
    for(let at=start;;at=Math.min(last,at+stride)){
      check(signal)
      let frame=null
      if(playing){
        const target=timeOf(at)
        const deadline=Date.now()+12000
        while(video.currentTime+.001<target&&!video.ended){
          check(signal)
          if(Date.now()>deadline){playing=false;video.pause();break}
          await new Promise(resolve=>{
            const timer=setTimeout(resolve,40)
            if(video.requestVideoFrameCallback)
              video.requestVideoFrameCallback(()=>{clearTimeout(timer);resolve()})
          })
        }
        if(playing&&!video.ended)frame=video
        else{playing=false;video.pause()}
      }
      if(!frame)frame=await seekTo(at)
      ctx.drawImage(frame,0,0,w,h)
      pixels.data.set(ctx.getImageData(0,0,w,h).data)
      tracker.step(pixels.data,at)
      progress('Tracking · '+Math.round((at-start+1)*100/(last-start+1))+'%')
      if(!drawn){
        drawn=true
        if(frame===video){
          try{
            video.playbackRate=2
            await video.play()
            playing=true
          }catch{
            playing=false
          }
        }
      }
      if(at===last)break
    }
    if(playing)video.pause()
    return {path:tracker.path,cuts:tracker.cuts,segments:trackingSegments(tracker.path,tracker.cuts),backend:tracker.backend}
  }finally{
    pool.close()
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

// A short-lived first-frame reader for the region picker. Source frames
// can differ from the timeline after trimming or splitting.
export async function trackingPreview(asset,at,signal){
  const v=document.createElement('video')
  const url=URL.createObjectURL(asset.blob)
  try{
    v.playsInline=true
    v.muted=true
    v.preload='auto'
    await waitFor(v,'loadeddata',signal,()=>{v.src=url})
    if(at>0)await waitFor(v,'seeked',signal,()=>{
      v.currentTime=Math.min(at/FPS,Math.max(0,(asset.tail??v.duration)-.001))
    })
    const thumb=document.createElement('canvas')
    const ratio=Math.min(1,960/Math.max(v.videoWidth,v.videoHeight))
    thumb.width=Math.round(v.videoWidth*ratio)
    thumb.height=Math.round(v.videoHeight*ratio)
    thumb.getContext('2d').drawImage(v,0,0,thumb.width,thumb.height)
    return thumb
  }finally{
    v.pause()
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}
