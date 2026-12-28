import {identify,readProject,writeProject,opened} from './projects.js'
import {saveDraft,fingerprint} from './interview-store.js'
import {renderInset,renderPicture} from './inset.js'
import {renderMotion} from './motion.js'
import {FPS,uid,active,source,clamp,evaluated,duration} from './edit.js'
import {renderModel,parseOBJ,parseMTL,modelPixels,paintPixels,drawBackdrop,locatePart} from './model.js'
import {loadGLTF} from './gltf.js'
import {parseSTEP,stepFile} from './step.js'
export const media=new Map()
export const offline=new Map()
export async function relinkLocal(id,file){
  const link=offline.get(id)
  if(!link||await fingerprint(file)!==link.digest)throw Error('Choose the matching original. This file has different content.')
  if(offline.get(id)!==link)throw Error('The active project changed. Try again.')
  const asset=await load(file,link.name,link.hint||0,id,link.kind,link.mtl&&[link.mtl])
  if(offline.get(id)!==link){release(asset);throw Error('The active project changed. Try again.')}
  if(link.interviewDigest)asset.interviewDigest=link.interviewDigest
  media.set(id,asset);offline.delete(id)
  return asset
}
let audioCtx,playing=[],playbackClock
export function audioContext(){return audioCtx??=new AudioContext({sampleRate:48000})}
export function event(elem,name,timeout=12000){
  return new Promise((resolve,reject)=>{
    const done=err=>{clearTimeout(timer);elem.removeEventListener(name,ok);elem.removeEventListener('error',bad);err?reject(err):resolve()}
    const ok=()=>done(),bad=()=>done(Error('This media cannot be decoded by this browser.'))
    const timer=setTimeout(()=>done(Error('Timed out while reading media. Try another codec.')),timeout)
    elem.addEventListener(name,ok);elem.addEventListener('error',bad)
  })
}
// Pool decoders by source. Share one object URL for independent seeks
// when one file appears on multiple tracks at different offsets.
const clipVideo=new WeakMap()
function openVideo(url){
  const video=document.createElement('video')
  video.preload='auto';video.muted=true;video.playsInline=true
  const ready=event(video,'loadeddata')
  video.src=url
  return {video,ready}
}
function release(a){
  for(const {video} of a.readers||[]){
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
  if(a.url)URL.revokeObjectURL(a.url)
  a.image?.close?.()
}
export function clearMedia(){
  stopSound()
  for(const a of media.values())release(a)
  media.clear();offline.clear()
}
function kindOf(blob,name){
  if(/\.(obj|glb|gltf)$/i.test(name)||stepFile(name))return 'model'
  const type=blob.type.split('/')[0]
  if(['image','audio','video'].includes(type))return type
  if(/\.(mov|mp4|webm|m4v|ogv|mkv)$/i.test(name))return 'video'
  if(/\.(mp3|wav|m4a|aac|flac|ogg|oga|opus)$/i.test(name))return 'audio'
  if(/\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(name))return 'image'
}
// True when the container lists an audio track, false when it lists only
// picture, or null when the file cannot be classified here.
async function sniffAudioTrack(blob){
  const head=new Uint8Array(await blob.slice(0,Math.min(blob.size,1024*1024)).arrayBuffer())
  if(head.length>=4&&head[0]===0x1a&&head[1]===0x45&&head[2]===0xdf&&head[3]===0xa3){
    let video=false,audio=false
    const cluster=head.findIndex((_,i)=>i+3<head.length&&head[i]===0x1f&&head[i+1]===0x43&&head[i+2]===0xb6&&head[i+3]===0x75)
    const end=cluster<0?head.length:cluster
    for(let i=0;i<end-2;i++){
      if(head[i]!==0x83||(head[i+1]&0x80)===0||(head[i+1]&0x7f)!==1)continue
      if(head[i+2]===1)video=true
      if(head[i+2]===2)audio=true
    }
    if(audio)return true
    if(video)return false
    return null
  }
  const scan=buf=>{
    let sawSound=false,sawVideo=false
    const walk=(start,stop)=>{
      let at=start
      while(at+8<=stop){
        let size=(buf[at]<<24|buf[at+1]<<16|buf[at+2]<<8|buf[at+3])>>>0
        const type=String.fromCharCode(buf[at+4],buf[at+5],buf[at+6],buf[at+7])
        if(size===1||size===0)return
        if(size<8||at+size>stop)return
        if(type==='hdlr'&&at+20<=stop){
          const handler=String.fromCharCode(buf[at+16],buf[at+17],buf[at+18],buf[at+19])
          if(handler==='soun')sawSound=true
          if(handler==='vide')sawVideo=true
        }
        if(type==='moov'||type==='trak'||type==='mdia'||type==='minf'||type==='stbl')walk(at+8,at+size)
        at+=size
      }
    }
    walk(0,buf.length)
    if(sawSound)return true
    if(sawVideo)return false
    return null
  }
  const first=scan(head)
  if(first===true)return true
  if(blob.size>head.length){
    const tail=new Uint8Array(await blob.slice(Math.max(0,blob.size-1024*1024)).arrayBuffer())
    const last=scan(tail)
    if(last===true)return true
    if(first===false||last===false)return false
  }
  return first
}
async function detectAudioTrack(blob,video){
  const sniffed=await sniffAudioTrack(blob).catch(()=>null)
  if(sniffed!==null)return sniffed
  const at=video.currentTime
  try{
    video.muted=true
    await video.play()
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    let present=null
    try{
      const stream=video.captureStream?.()
      if(stream)present=stream.getAudioTracks().length>0
    }catch{}
    if(present==null&&typeof video.webkitAudioDecodedByteCount==='number')
      present=video.webkitAudioDecodedByteCount>0
    video.pause()
    if(Math.abs(video.currentTime-at)>0.001){
      const reset=event(video,'seeked')
      video.currentTime=at
      await reset
    }
    return present
  }catch{
    try{video.pause()}catch{}
    return null
  }
}
export function silentVideoNote(asset,name=asset?.name){
  if(!asset||asset.kind!=='video'||asset.audio||asset.rangeAudio)return
  if(asset.hasAudio===false)return
  return name+' has no decodable audio. Add a separate WAV track if needed.'
}
// An OBJ names its material files with `mtllib`. Prefer that name, then the
// OBJ's own base name, then a single candidate.
const base=s=>s.split(/[\\/]/).pop().replace(/\.[^.]*$/,'').toLowerCase()
const materialLibraries=text=>[...text.matchAll(/^mtllib[ \t]+(.+?)[ \t]*$/gm)].map(m=>m[1])
function companion(text,name,libraries){
  const wanted=materialLibraries(text).map(base)
  return libraries.find(m=>wanted.includes(base(m.name)))||libraries.find(m=>base(m.name)===base(name))||
    (libraries.length===1?libraries[0]:null)
}
// Whether an MTL dropped on its own belongs to an OBJ already in the pool.
export function wantsLibrary(asset,name){
  return asset.kind==='model'&&!asset.mtl&&!!asset.missingMTL&&base(asset.missingMTL)===base(name)
}
async function load(blob,name,hint,id,kind,libraries=[],progress){
  if(!Number.isFinite(hint)||hint<0)throw Error('Invalid capture duration.')
  kind=kind||kindOf(blob,name)
  if(!['image','audio','video','model'].includes(kind))throw Error('Use a browser-readable video, image, audio file, 3D model (OBJ, GLB, glTF, STEP), SRT or TXT script.')
  if(kind!=='video'&&blob.size>536870912)throw Error('Choose a file under 512 MiB.')
  const a={id,kind,blob,name,hint,len:180}
  try{
    if(kind==='model'&&stepFile(name)){
      a.mesh=await parseSTEP(blob,{name,progress})
    }else if(kind==='model'&&/\.(glb|gltf)$/i.test(name)){
      if(blob.size>64e6)throw Error('GLB or glTF must be smaller than 64 MB.')
      a.mesh=await loadGLTF(await blob.arrayBuffer())
    }else if(kind==='model'){
      if(blob.size>8e6)throw Error('OBJ must be smaller than 8 MB.')
      const text=await blob.text(),mtl=companion(text,name,libraries)
      a.mesh=parseOBJ(text,mtl&&parseMTL(mtl.text))
      if(mtl)a.mtl={name:mtl.name,text:mtl.text}
      else a.missingMTL=materialLibraries(text)[0]
    }else if(kind==='image'){
      a.image=await createImageBitmap(blob)
    }else{
      if(kind==='video'){
        a.url=URL.createObjectURL(blob)
        const reader=openVideo(a.url)
        const v=reader.video
        a.video=v;a.readers=[reader]
        await reader.ready
        if(!v.videoWidth||!v.videoHeight)throw Error('Missing video stream.')
        // Unfinalized WebM streams can report Infinity until the first seek
        // past EOF. Seek once at import so renders can hold the last frame.
        if(!Number.isFinite(v.duration)){
          const found=event(v,'seeked')
          v.currentTime=hint?hint+1:1e7
          await found
          if(!Number.isFinite(v.duration)&&v.buffered.length)a.tail=v.buffered.end(v.buffered.length-1)
          if(v.currentTime>0){
            const reset=event(v,'seeked')
            v.currentTime=0
            await reset
          }
        }
        // The next decoder for this source may still have unknown duration
        // when it seeks for the first time, including into a held tail.
        if(Number.isFinite(v.duration))a.tail=v.duration
        const seconds=hint||a.tail||v.duration
        if(!Number.isFinite(seconds)||seconds<=0)throw Error('Missing video duration.')
        a.len=Math.max(1,Math.round(seconds*FPS))
      }
      // A capture has independent sound tracks. Imported videos can have
      // embedded audio, so try decoding the sound stream there as well.
      if(kind==='video'&&!hint&&(blob.size>536870912||a.len>27000))a.rangeAudio=true
      else if(kind==='audio'||!hint){
        try{
          a.audio=await audioContext().decodeAudioData(await blob.arrayBuffer())
          if(kind==='audio'){
            const seconds=hint&&Math.abs(a.audio.duration-hint)<=1/FPS?hint:a.audio.duration
            a.len=Math.max(1,Math.round(seconds*FPS))
          }
        }catch{
          if(kind==='audio')throw Error('This recording could not be decoded. Try a WAV file.')
        }
      }
      if(kind==='video'&&!hint)a.hasAudio=a.audio?true:await detectAudioTrack(blob,a.video)
    }
    if(!Number.isFinite(a.len)||a.len>(kind==='video'?864000:108000))throw Error('Use up to eight hours of video or one hour of audio.')
    return a
  }catch(error){
    release(a)
    throw error
  }
}
// `libraries` are imported .mtl files as [{name, text}]. An OBJ keeps the
// one it uses, and saved projects store its text with the OBJ.
export async function ingest(blob,name=blob.name,hint=0,id=uid(),kind,libraries,progress){
  const a=await load(blob,name,hint,id,kind,libraries,progress)
  if(media.has(id))release(media.get(id))
  media.set(id,a);offline.delete(id)
  return a
}
// A long interview has no full decoded soundtrack. The verified link is
// available after reload, before playback fetches its first preview window.
export function interviewClip(p,c){
  return !!p.interview&&c.kind==='video'&&c.src===p.shortSource?.src
}
export function canUseAudio(p,c,inputs=media){
  const asset=inputs.get(c.src)
  if(!asset||!['audio','video'].includes(c.kind))return false
  if(interviewClip(p,c)){
    if(asset.interviewDigest!==p.interview.digest)return false
    if(asset.rangeAudio&&asset.blob)return true
  }
  return !!asset.audio
}

// Solo is additive. Empty lanes and offline sources must never silence
// tracks the user can still hear. Picture visibility is independent.
export function trackLevels(p,inputs=media){
  const solo=p.tracks.some(t=>t.solo&&!t.muted&&t.clips.some(c=>canUseAudio(p,c,inputs)))
  return new Map(p.tracks.map(t=>[t,t.muted||solo&&!t.solo?0:t.gain??1]))
}
function soundPlan(p,inputs,live=false){
  const levels=trackLevels(p,inputs)
  const plan=[]
  for(const track of p.tracks){
    const level=levels.get(track)
    // Schedule muted buffers at zero for live toggles only. Missing ranges
    // stay unloaded until the user needs them.
    if(!live&&!level)continue
    for(const clip of track.clips){
      if(!clip.volume||!canUseAudio(p,clip,inputs))continue
      const a=inputs.get(clip.src),slice=a.audio?null:a.interviewAudio
      if(slice&&(slice.start>clip.off||slice.end<clip.off+clip.len)){
        if(level)throw Error('Refresh the interview audio before playing.')
        continue
      }
      const buffer=a.audio||slice?.buffer
      if(buffer)plan.push({clip,track,buffer,start:slice?.start||0,level})
    }
  }
  return plan
}
export function sounds(p,inputs=media){
  return soundPlan(p,inputs).map(s=>s.clip)
}
function schedule(plan,ctx,from,clock){
  const nodes=[]
  for(const {clip,track,buffer,start,level} of plan){
    const first=Math.max(from,clip.start),off=(source(clip,first)-start)/FPS,len=(clip.start+clip.len-first)/FPS
    if(len<=0||off>=buffer.duration)continue
    const src=ctx.createBufferSource();src.buffer=buffer
    const gain=ctx.createGain();gain.gain.value=level*clip.volume
    src.connect(gain).connect(ctx.destination)
    src.start(clock+(first-from)/FPS,off,len)
    nodes.push({src,gain,track,clip})
  }
  return nodes
}
export function updateLiveMix(p){
  const levels=trackLevels(p)
  for(const {gain,track,clip} of playing)
    gain.gain.setTargetAtTime(levels.get(track)*clip.volume,audioCtx.currentTime,.008)
}
export function startSound(p,f){
  stopSound()
  const plan=soundPlan(p,media,true)
  if(!plan.length)return
  const ctx=audioContext()
  // Queue the first samples before the next render quantum. Video follows
  // presentation time even when the tab is busy or the device is buffered.
  const start=ctx.currentTime+.02
  const clock=playbackClock={start,last:0}
  ctx.resume().catch(()=>{if(clock===playbackClock)playbackClock=null})
  playing=schedule(plan,ctx,f,start)
}
export function playbackFrame(initial,origin){
  const clock=playbackClock
  if(!clock)return initial+Math.floor((performance.now()-origin)*FPS/1000)
  let at=audioCtx.currentTime
  const out=audioCtx.getOutputTimestamp?.()
  if(out?.performanceTime>0&&out.contextTime<=at&&out.contextTime>=0){
    // Output timestamp is the device's presentation position. Interpolate
    // only up to the last submitted sample and never move backwards.
    const elapsed=audioCtx.state==='running'?Math.max(0,performance.now()-out.performanceTime)/1000:0
    at=Math.min(at,out.contextTime+elapsed)
  }else at-=audioCtx.outputLatency||audioCtx.baseLatency||0
  clock.last=Math.max(clock.last,at-clock.start)
  return initial+Math.floor(clock.last*FPS)
}
export function stopSound(){
  playbackClock=null
  for(const {src,gain} of playing){src.stop();src.disconnect();gain.disconnect()}
  playing=[]
  for(const a of media.values())for(const r of a.readers||[])r.video.pause()
}
export async function mix(p,inputs=media){
  const plan=soundPlan(p,inputs)
  if(!plan.length)return null
  const n=duration(p)*1600
  const ctx=new OfflineAudioContext(2,n,48000)
  schedule(plan,ctx,0,0)
  const buf=await ctx.startRendering()
  const pcm=new Int16Array(n*2)
  for(let ch=0;ch<2;ch++){
    const data=buf.getChannelData(ch)
    for(let i=0;i<n;i++)pcm[i*2+ch]=clamp(Math.round(data[i]*32768),-32768,32767)
  }
  return pcm.buffer
}
const sources=c=>media.get(c.src)
async function position(reader,frame,live,tail){
  const v=reader.video
  if(v.readyState<2&&!v.seeking)await reader.ready
  const end=tail??(Number.isFinite(v.duration)?v.duration:undefined)
  // Keep original timestamps. For a sparse screen recording the final frame
  // may precede the wall clock stop by seconds. Hold it until the clip ends.
  const time=frame/FPS+.00005
  const target=end===undefined?time:clamp(time,0,Math.max(0,end-.001))
  if(live&&(end===undefined||time<end)){
    if(Math.abs(v.currentTime-target)>.08)v.currentTime=target
    if(v.paused)v.play().catch(()=>{})
    return
  }
  v.pause()
  if(Math.abs(v.currentTime-target)>.0005){
    const done=event(v,'seeked')
    v.currentTime=target
    await done
  }else if(v.seeking)await event(v,'seeked')
}
const offscreenFrames=new WeakMap()
export async function prepare(p,f,live=false,output=null,pool=null){
  const jobs=[],used=new Map()
  for(const t of p.tracks)if(!t.hidden)for(const c of t.clips){
    if(!active(c,f))continue
    if(c.kind==='model'&&output&&!live){
      const asset=sources(c),params=evaluated(c,f),{width,height}=output.canvas
      jobs.push(modelPixels(width,height,source(c,f)/FPS,asset?.mesh?{...params,mesh:asset.mesh}:params).then(data=>{
        if(data)offscreenFrames.set(c,{f,data,output})
      }))
    }
    if(c.kind!=='video')continue
    const a=sources(c),frame=source(c,f)
    if(!a?.readers)throw Error('Missing video source for '+c.name+'.')
    if(!used.has(a))used.set(a,new Map())
    const frames=used.get(a)
    if(pool){
      if(!frames.has(frame)){
        const index=frames.size
        frames.set(frame,pool.get(a,frame,index).then(async image=>{
          if(image)return image
          const reader=a.readers[index]??=openVideo(a.url)
          await position(reader,frame,false,a.tail)
          return reader.video
        }))
      }
      jobs.push(frames.get(frame).then(image=>clipVideo.set(c,image)))
      continue
    }
    let r=frames.get(frame)
    if(!r){
      const index=frames.size
      r=a.readers[index]??=openVideo(a.url)
      frames.set(frame,r)
      jobs.push(position(r,frame,live,a.tail))
    }
    clipVideo.set(c,r.video)
  }
  for(const a of media.values())if(a.readers){
    const n=used.get(a)?.size||0
    for(let i=n;i<a.readers.length;i++)a.readers[i].video.pause()
  }
  if(jobs.length)await Promise.all(jobs)
}
function title(ctx,w,h,c){
  const sz=c.size*Math.min(w,h)/1080*(h>w?1.16:1)
  ctx.font='700 '+sz+'px Arial,sans-serif'
  ctx.textBaseline='middle'
  const limit=w*.86
  const lines=[]
  for(const line of c.name.split('\n')){
    let running=''
    for(const word of line.split(/\s+/)){
      if(running&&ctx.measureText(running+' '+word).width>limit){lines.push(running);running=''}
      running+=(running?' ':'')+word
    }
    lines.push(running)
  }
  // Each line keeps its own box with an even gap to the next one.
  const pitch=sz*1.42,box=sz*1.18
  const total=lines.length*pitch
  const y=clamp(h*(.5+c.y/100),total/2+sz*.35,h-total/2-sz*.35)
  const key=c.highlight?.toLowerCase()
  for(let i=0;i<lines.length;i++){
    const txt=lines[i],width=ctx.measureText(txt).width
    const cy=y+(i-(lines.length-1)/2)*pitch
    ctx.save();ctx.translate(clamp(w*(.5+c.x/100),Math.min(width,limit)/2+sz*.38,w-Math.min(width,limit)/2-sz*.38),cy)
    ctx.scale(Math.min(1,limit/Math.max(width,1)),1)
    ctx.fillStyle='rgba(7,8,11,.88)'
    ctx.beginPath();ctx.roundRect(-width/2-sz*.35,-box/2,width+sz*.7,box,sz*.13);ctx.fill()
    let at=0
    while(at<txt.length){
      const k=key?txt.toLowerCase().indexOf(key,at):-1
      ctx.fillStyle='white';ctx.fillText(txt.slice(at,k<0?txt.length:k),-width/2+ctx.measureText(txt.slice(0,at)).width,sz*.04)
      if(k<0)break
      ctx.fillStyle=c.color;ctx.fillText(txt.slice(k,k+key.length),-width/2+ctx.measureText(txt.slice(0,k)).width,sz*.04)
      at=k+key.length
    }
    ctx.restore()
  }
}
export const sourceImage=c=>sources(c)?.image||clipVideo.get(c)||sources(c)?.video
export const modelParams=(c,asset=sources(c))=>asset?.mesh?{...c,mesh:asset.mesh}:c
// Clips saved before the backdrop setting existed keep the studio backdrop.
export const modelBackdrop=c=>c.backdrop!=='none'
let modelLayer
function drawModel(ctx,w,h,c,raw,f,asset){
  const studio=modelBackdrop(c)
  // The backdrop fills the frame and ignores the clip transform. A fade or
  // grade applies once to the backdrop and the model that occludes it.
  let g=ctx
  if(studio&&(ctx.globalAlpha!==1||(ctx.filter&&ctx.filter!=='none'))){
    modelLayer??=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas')
    if(modelLayer.width!==w)modelLayer.width=w
    if(modelLayer.height!==h)modelLayer.height=h
    g=modelLayer.getContext('2d')
    g.setTransform(1,0,0,1,0,0)
    g.globalAlpha=1
    g.filter='none'
    g.clearRect(0,0,w,h)
  }
  if(studio)drawBackdrop(g,w,h)
  g.save()
  g.translate(w*(.5+c.x/100),h*(.5+c.y/100))
  g.scale(c.scale,c.scale);g.translate(-w/2,-h/2)
  const prefetched=offscreenFrames.get(raw)
  if(prefetched?.f===f&&prefetched.output===ctx){
    offscreenFrames.delete(raw)
    paintPixels(g,prefetched.data)
  }else renderModel(g,w,h,source(c,f)/FPS,modelParams(c,asset),true,false)
  g.restore()
  if(g!==ctx)ctx.drawImage(modelLayer,0,0)
}
// A part callout follows the topmost model below it that has the part.
// The point is in frame fractions, including that model clip's transform.
// Callouts drawn later on the same frame avoid the labels in `placed`.
function partAnchor(scenes,m,w,h,placed){
  for(const {c,seconds} of scenes){
    const at=locatePart(w,h,seconds,modelParams(c),m.part,m.at)
    const x=px=>.5+c.x/100+(px/w-.5)*c.scale,y=py=>.5+c.y/100+(py/h-.5)*c.scale
    if(at)return {x:x(at.x),y:y(at.y),cx:x(at.cx),cy:y(at.cy),vx:x(at.vx??at.x),vy:y(at.vy??at.y),visible:at.visible,hidden:!!at.hidden,placed}
  }
  return null
}
export function draw(ctx,p,f,{bypassColor}={}){
  const {width:w,height:h}=ctx.canvas
  ctx.fillStyle='#090a0d';ctx.fillRect(0,0,w,h)
  let anchor,tracked=false
  const scenes=[],placed=[]
  for(let i=p.tracks.length-1;i>=0;i--){
    const t=p.tracks[i]
    if(t.hidden||t.type==='audio')continue
    const raw=t.clips.find(c=>active(c,f))
    if(!raw)continue
    const c=evaluated(raw,f),asset=sources(c)
    ctx.save()
    try{
      ctx.globalAlpha=c.opacity*(c.fade?clamp(Math.min(f-c.start,c.start+c.len-1-f)/c.fade,0,1):1)
      if(c.kind==='text'){
        if(!c.motion)title(ctx,w,h,c)
        else if(c.motion.part){
          const point=partAnchor(scenes,c.motion,w,h,placed)
          if(point)renderMotion(ctx,w,h,c,source(c,f),point)
        }else if(!(c.motion.track&&tracked&&!anchor))renderMotion(ctx,w,h,c,source(c,f),c.motion.track?anchor:null)
        continue
      }
      if(c.id!==bypassColor&&(c.brightness!==1||c.contrast!==1||c.saturation!==1))ctx.filter='brightness('+c.brightness+') contrast('+c.contrast+') saturate('+c.saturation+')'
      if(c.kind==='model'){
        drawModel(ctx,w,h,c,raw,f,asset)
        scenes.unshift({c,seconds:source(c,f)/FPS})
        continue
      }
      ctx.translate(w*(.5+c.x/100),h*(.5+c.y/100))
      ctx.scale(c.scale,c.scale);ctx.translate(-w/2,-h/2)
      const img=asset?.image||clipVideo.get(raw)||asset?.video
      if(!img)throw Error('Missing media source for '+c.name+'.')
      const paint=c.inset?renderInset:renderPicture
      const point=paint(ctx,w,h,c,img,source(c,f))
      // An untracked webcam leaves the underlying picture's callout intact.
      if(c.tracking||(tracked&&!c.inset)){
        tracked=true
        anchor=point?{x:.5+c.x/100+(point.x/w-.5)*c.scale,
                     y:.5+c.y/100+(point.y/h-.5)*c.scale}:null
      }
    }finally{ctx.restore()}
  }
}
// Take the snapshot at invocation. Serialize asynchronous hashing, IDB
// commits and interview mirrors in the same order as the user's edits.
let pending=Promise.resolve()
export function save(p,options={}){
  identify(p)
  const copy=structuredClone(p)
  const files=[...media.values()]
    .map(({id,name,hint,blob,kind,take,takeOffset,sync,interviewDigest,mtl})=>
      ({id,name,hint,blob,kind,take,takeOffset,sync,interviewDigest,...mtl&&{mtl}}))
  files.push(...offline.values())
  const job=pending.then(async()=>{
    const row=await writeProject(copy,files,options)
    if(copy.interview)await saveDraft(copy)
    return row
  })
  pending=job.catch(()=>{})
  return job
}
export async function restore(id,rev,position={}){
  await pending
  const cached=await readProject(id,rev)
  if(!cached||cached.p?.version!==1)return null
  // Decode before switching projects so a damaged file cannot partially
  // replace the active edit, or leave live decoders and object URLs behind.
  const loaded=[]
  try{
    for(const a of cached.files){
      if(!a.blob&&(a.linked||a.interviewDigest))continue
      const item=await load(a.blob,a.name,a.hint||0,a.id,a.kind,a.mtl&&[a.mtl])
      if(a.interviewDigest)item.interviewDigest=a.interviewDigest
      if(a.take)Object.assign(item,{take:a.take,takeOffset:a.takeOffset,sync:a.sync})
      loaded.push(item)
    }
  }catch(error){
    for(const a of loaded)release(a)
    throw error
  }
  clearMedia()
  for(const a of loaded)media.set(a.id,a)
  for(const a of cached.files)if(!a.blob&&a.linked)offline.set(a.id,a)
  opened(cached.row)
  Object.assign(position,{frame:cached.frame,selected:cached.selected,n:cached.row?.n})
  return cached.p
}
