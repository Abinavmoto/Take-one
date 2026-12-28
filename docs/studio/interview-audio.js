import {extractAudio} from './long-audio.js'

const readers=new WeakMap()
export function closeInterviewAudio(asset){
  const entry=readers.get(asset)
  if(!entry)return
  clearTimeout(entry.timer)
  entry.worker.terminate()
  readers.delete(asset)
  entry.cancel?.()
}
function decode(asset,start,len,signal,progress){
  return new Promise((resolve,reject)=>{
    let entry=readers.get(asset)
    if(entry?.cancel){reject(new DOMException('The interview reader is busy.','InvalidStateError'));return}
    if(entry&&entry.blob!==asset.blob){
      closeInterviewAudio(asset)
      entry=null
    }
    const blob=entry?null:asset.blob
    if(!entry){
      const worker=new Worker(new URL('./interview-reader.js',import.meta.url),{type:'module'})
      entry={worker,blob}
      readers.set(asset,entry)
    }
    clearTimeout(entry.timer)
    const {worker}=entry
    const abort=()=>closeInterviewAudio(asset)
    function finish(error,result){
      clearTimeout(entry.timer)
      signal?.removeEventListener('abort',abort)
      worker.onmessage=worker.onerror=null
      entry.cancel=null
      if(error){
        closeInterviewAudio(asset)
        reject(error)
      }else{
        entry.timer=setTimeout(abort,60000)
        resolve(result)
      }
    }
    entry.cancel=()=>finish(new DOMException('Audio read cancelled.','AbortError'))
    signal?.addEventListener('abort',abort,{once:true})
    const timeout=()=>{
      clearTimeout(entry.timer)
      entry.timer=setTimeout(()=>finish(Error('Local decoder stalled.')),30000)
    }
    timeout()
    worker.onerror=e=>finish(Error(e.message||'Audio reader unavailable.'))
    worker.onmessage=({data})=>{
      if(data.error)finish(Object.assign(Error(data.error),{missing:data.missing}))
      else if(data.planes)finish(null,data)
      else{timeout();progress('Decoding local audio…',data.progress)}
    }
    try{worker.postMessage({blob,start,len})}catch(error){finish(error)}
  })
}
async function pcm(planes,rate,length){
  const buffer=new AudioBuffer({sampleRate:rate,length:planes[0].length,numberOfChannels:planes.length})
  planes.forEach((p,ch)=>buffer.copyToChannel(p,ch))
  if(rate===48000)return buffer
  // Resample the continuous interval in one pass, preserving filter state
  // across compressed packets. The padded ends are outside the ASR core.
  const ctx=new OfflineAudioContext(planes.length,length,48000)
  const source=ctx.createBufferSource()
  source.buffer=buffer
  source.connect(ctx.destination);source.start()
  return ctx.startRendering()
}
export async function readInterviewAudio(asset,start,len,{signal,progress=()=>{},playback=false}={}){
  signal?.throwIfAborted()
  if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(len)||len<1||len>9000||start+len>asset.len)
    throw Error('Invalid interview audio interval.')
  const length=len*1600
  if(asset.audio?.sampleRate===48000){
    const {audio}=asset
    if(audio.length+1600<(start+len)*1600)throw Error('Soundtrack ends before the requested interval.')
    const buffer=new AudioBuffer({sampleRate:48000,length,numberOfChannels:Math.min(audio.numberOfChannels,2)})
    for(let ch=0;ch<buffer.numberOfChannels;ch++)audio.copyFromChannel(buffer.getChannelData(ch),ch,start*1600)
    return {buffer,reader:'Decoded audio'}
  }
  if(!playback&&asset.blob&&globalThis.Worker&&globalThis.AudioDecoder){
    try{
      const {planes,rate,reader}=await decode(asset,start,len,signal,progress)
      const buffer=await pcm(planes,rate,length)
      signal?.throwIfAborted()
      return {buffer,reader}
    }catch(e){
      if(e.name==='AbortError'||e.name==='InvalidStateError'||e.missing)throw e
      signal?.throwIfAborted()
      progress('Using playback speed · '+e.message,0)
    }
  }
  const wav=await extractAudio(asset,start,len,{signal,progress,interview:true})
  const ctx=new OfflineAudioContext(2,length,48000)
  const buffer=await ctx.decodeAudioData(await wav.arrayBuffer())
  signal?.throwIfAborted()
  if(buffer.length!==length)throw Error('Unexpected soundtrack length.')
  return {buffer,reader:'Playback speed'}
}
