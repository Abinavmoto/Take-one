// No upload. All media is written in this worker, with a bounded frame queue.
import {writer,table,reserve} from './mp4.js'
import {createBloodAVC} from './blood-avc.js'
import {encodeAAC} from './aac.js'
import {isNativeMode,nativeGroupEncoder} from './native-avc.js'
let blood,hw,native,mp4,opts,config,sink,buffer,buffered=0,writes=0,video=[],audio=[],parts=[],size=0,head=0
let failure,started,encodeMs=0,writeMs=0,pending=[],processed=0,pcmKind=0,delay=0,audioEncoder=''
function check(){if(failure)throw failure}
async function load(name){
  const r=await fetch(new URL(name,import.meta.url))
  if(!r.ok)throw Error('Cannot load '+name+'. Reload the studio.')
  return r.arrayBuffer()
}
// File-system writes cross a browser process boundary. Coalesce small
// access units into a bounded 2 MiB slab and await each write before reuse.
async function writeBlock(bytes){
  const t=performance.now()
  await sink.write(bytes)
  writes++
  writeMs+=performance.now()-t
}
async function flushFile(){
  if(!buffered)return
  await writeBlock(buffer.subarray(0,buffered))
  buffered=0
}
async function send(data){
  size+=data.byteLength
  if(sink){
    if(buffered+data.byteLength>buffer.length)await flushFile()
    if(data.byteLength>=buffer.length)await writeBlock(data)
    else{buffer.set(data,buffered);buffered+=data.byteLength}
  }
  else {
    if(size>512*1024**2)throw Error('Browser memory limit reached. Choose a disk destination, a shorter range or Compact.')
    parts.push(data)
  }
}
function addVideo(bytes,isKey){
  video.push((bytes.length|(isKey?0x80000000:0))>>>0)
  pending.push(bytes)
}
async function drain(){
  const batch=pending;pending=[]
  if(!batch.length)return
  for(const bytes of batch)await send(bytes)
}
async function start(o){
  opts=o
  const {width,height,fps,mode}=o
  started=performance.now()
  mp4=await writer(await load('blood-isom.wasm'))
  if(isNativeMode(mode)){
    native=nativeGroupEncoder({width,height,mode,tryCache:o.nativeCache,onGroup:async samples=>{
      for(const sample of samples)addVideo(sample.bytes,sample.key)
      await drain()
    }})
  }else if(mode==='blood'||mode==='balanced'){
    blood=await createBloodAVC()
    opts.pointer=blood.avc_init(width,height,fps,mode==='balanced'?'balanced':'exact'); if(!opts.pointer)throw Error('Blood AVC cannot initialize this frame size.')
  }else{
    if(!self.VideoEncoder)throw Error('Browser compression unavailable. Use Blood.')
    let prev=-1
    const options={codec:'avc1.42002a',width,height,framerate:fps,bitrate:width*height>1000000?18000000:9000000,latencyMode:'realtime',avc:{format:'avc'}}
    if(!(await VideoEncoder.isConfigSupported(options)).supported)throw Error('Browser H.264 unavailable. Use Blood.')
    if(o.accelerated){
      const accelerated={...options,hardwareAcceleration:'prefer-hardware'}
      try{if((await VideoEncoder.isConfigSupported(accelerated)).supported)options.hardwareAcceleration='prefer-hardware'}catch{}
    }
    hw=new VideoEncoder({error:e=>failure=e,output(chunk,meta){
      if(chunk.timestamp<=prev)failure=Error('Unexpected frame reorder. Use Blood.')
      prev=chunk.timestamp
      if(meta?.decoderConfig?.description)config=new Uint8Array(meta.decoderConfig.description).slice()
      const b=new Uint8Array(chunk.byteLength);chunk.copyTo(b);addVideo(b,chunk.type==='key')
    }})
    hw.configure(options)
  }
  // The index is written into this space last, ahead of the media.
  opts.space=reserve(o.frames,fps)
  head=size=32+opts.space+16
  if(o.file) {
    sink=await o.file.createWritable();buffer=new Uint8Array(2*1024*1024)
    await writeBlock(new Uint8Array(head))
  }
  postMessage({type:'ready'})
}
async function frame(m){
  const t=performance.now(),k=m.i%(opts.fps*4)===0
  if(native){
    processed=await native.frame(m.pixels)
  }else if(blood){
    const input=new Uint8Array(blood.memory.buffer,opts.pointer,m.pixels.byteLength)
    input.set(new Uint8Array(m.pixels))
    const n=blood.avc_encode(+k)
    if(!n)throw Error('The video encoder rejected frame '+m.i)
    addVideo(new Uint8Array(blood.memory.buffer,blood.avc_output(),n).slice(),!!blood.avc_key())
  }else{
    try{hw.encode(m.frame,{keyFrame:k})}finally{m.frame.close()}
    while(hw.encodeQueueSize>3){check();await new Promise(r=>setTimeout(r,2))}
  }
  encodeMs+=performance.now()-t
  check();await drain();if(!native)processed++
  postMessage({type:'ack',processed,size,encodeMs,writeMs})
}
// AAC-LC by default, which X and most players require. ALAC is an explicit
// lossless choice for masters.
async function soundtrack(pcm){
  if(!pcm)return
  if(opts.audio!=='alac'){
    const aac=await encodeAAC(pcm)
    for(const packet of aac.packets){audio.push(packet.length);await send(packet)}
    pcmKind=2;delay=aac.delay;audioEncoder=aac.encoder
    return
  }
  pcmKind=1
  const bytes=new Uint8Array(pcm)
  for(let i=0;i<bytes.length;i+=16384){
    const block=mp4(bytes.subarray(i,i+16384),2)
    audio.push(block.length);await send(block)
  }
}
async function finish(m){
  if(native){
    const t=performance.now()
    config=await native.finish(video)
    encodeMs+=performance.now()-t
  }else if(blood){
    blood.avc_level?.()
    const ptr=blood.avc_config()
    config=new Uint8Array(blood.memory.buffer,ptr,blood.avc_config_size()).slice()
  }else{
    const t=performance.now();await hw.flush();encodeMs+=performance.now()-t;check();hw.close();await drain()
  }
  if(!config||video.length!==opts.frames)throw Error('Video is incomplete. Nothing was saved.')
  if(config.length>1024)throw Error('The video encoder configuration is too large.')
  await soundtrack(m.pcm)
  const samples=table(opts.width,opts.height,opts.fps,config,video,audio,pcmKind,opts.space,delay)
  const index=mp4(samples,0)
  if(index.length!==head||new DataView(index.buffer).getBigUint64(head-8)!==BigInt(size-head+16))throw Error('MP4 byte counts differ.')
  const blob=sink?null:new Blob([index,...parts],{type:'video/mp4'})
  if(sink){
    await flushFile()
    await sink.seek(0)
    await writeBlock(index)
    await sink.close()
    sink=null
  }
  parts=[]
  postMessage({type:'complete',blob,bytes:size,frames:video.length,audio:['none','ALAC','AAC-LC'][pcmKind],audioEncoder,
    encodeMs,writeMs,writes,workerMs:performance.now()-started,
    ...native&&{nativeGroups:native.groups,nativeTransport:native.transport,backend:'Native Blood AVC + browser composition'}})
}
async function cancel(){
  native?.cancel()
  if(sink)await sink.abort().catch(()=>{})
  if(hw&&hw.state!=='closed')hw.close()
}
let queue=Promise.resolve(),stopped=false
self.onmessage=({data:m})=>{
  // Abort a running loopback request before waiting behind its frame ack.
  if(m.type==='native-abort'){native?.cancel();return}
  queue=queue.then(async()=>{
    if(stopped)return
    if(m.type==='start')await start(m)
    if(m.type==='frame')await frame(m)
    if(m.type==='finish')await finish(m)
    if(m.type==='cancel'){stopped=true;await cancel();postMessage({type:'cancelled'})}
  }).catch(async error=>{stopped=true;await cancel();postMessage({type:'error',error:error.message||String(error)})})
}
