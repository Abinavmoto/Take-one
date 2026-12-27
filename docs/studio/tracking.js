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
// Local single-object tracking. Pixels, shot detection, patch search and the
// Covryn filter run in Blood. JS owns the browser reader and frame clock.
import {videoPool} from './fast-video.js'
const FPS=30
const backend='Covryn (single target) · Blood/WASM'
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const center=(v,extent)=>clamp(v,extent/2,1-extent/2)
const aborted=()=>new DOMException('Tracking cancelled.','AbortError')
function check(signal){if(signal?.aborted)throw aborted()}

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
    const cut=last>=0&&result===1,dt=last<0?0:(at-last)/FPS
    if(cut){
      cuts.push(at)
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
    const width=s[10]?s[4]/w:z[2]/w,height=s[10]?s[5]/h:z[3]/h
    const point={at,x:center((s[10]?s[0]:z[0])/w,width),y:center((s[10]?s[2]:z[1])/h,height),
                 w:width,h:height,confidence:ended?0:z[4]}
    path.push(point)
    last=at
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
    for(let at=start;;at=Math.min(last,at+stride)){
      check(signal)
      const frame=await pool.get(asset,at)
      check(signal)
      if(!frame){
        const t=Math.min((at+.05)/FPS,Number.isFinite(end)?Math.max(0,end-.001):Infinity)
        if(Math.abs(video.currentTime-t)>.002)
          await waitFor(video,'seeked',signal,()=>{video.currentTime=t})
      }
      ctx.drawImage(frame??video,0,0,w,h)
      tracker.step(ctx.getImageData(0,0,w,h).data,at)
      progress('Tracking · '+Math.round((at-start+1)*100/(last-start+1))+'%')
      if(at===last)break
    }
    return {path:tracker.path,cuts:tracker.cuts,backend:tracker.backend}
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
