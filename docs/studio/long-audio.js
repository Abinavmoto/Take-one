import {CaptureClock,prepareCapture} from './sync.js'
import {FPS} from './edit.js'

// This same-origin module runs in the audio rendering thread too. Only the
// selected range is collected. Batch 16 quanta to avoid taxing the UI thread.
if(typeof registerProcessor==='function'){
  registerProcessor('blood-range',class extends AudioWorkletProcessor{
    constructor(){super();this.used=0}
    process([input]){
      if(!input?.length)return true
      if(!this.used){
        this.at=currentFrame
        this.planes=input.slice(0,2).map(()=>new Float32Array(2048))
      }
      const n=input[0].length
      for(let i=0;i<this.planes.length;i++)this.planes[i].set(input[i]||input[0],this.used)
      this.used+=n
      if(this.used===2048){
        this.port.postMessage({at:this.at,planes:this.planes},this.planes.map(p=>p.buffer))
        this.used=0
      }
      return true // Leave the output silent.
    }
  })
}

// MediaElementAudioSourceNode delegates demux and seek to the local browser.
// Capture at normal speed. The output has an exact frame count. The in-point
// follows the media playback clock and may differ by a device latency.
export async function extractAudio(asset,start,len,{signal,progress=()=>{},interview=false}={}){
  const aborted=()=>new DOMException('Audio capture cancelled.','AbortError')
  if(signal?.aborted)throw aborted()
  if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(len)||len<1||len>300*FPS)
    throw Error('Select between one frame and five minutes of audio.')
  if(!asset?.blob&&!asset?.url?.startsWith('blob:'))throw Error('Import a local video first.')
  if(!globalThis.AudioContext||!globalThis.AudioWorkletNode)
    throw Error('Open the studio on localhost or HTTPS in a browser with Web Audio.')
  const media=document.createElement('audio')
  const context=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
  let src,node,url,timer,finished=false,origin,fail
  const rate=context.sampleRate,from=start/FPS,duration=len/FPS
  const want=Math.round(duration*rate)
  const cancel=()=>fail(aborted())
  try{
    return await new Promise((resolve,reject)=>{
      fail=reject
      signal?.addEventListener('abort',cancel,{once:true})
      const timeout=()=>{clearTimeout(timer);timer=setTimeout(()=>reject(Error('Audio stalled. Keep the tab active and check that this video has a playable soundtrack.')),12000)}
      timeout()
      progress('Opening local soundtrack…',0)
      const resumed=context.resume()
      const worklet=context.audioWorklet.addModule(import.meta.url)
      const ready=new Promise(done=>media.onloadedmetadata=done)
      media.onerror=()=>reject(Error('This soundtrack cannot be decoded. Import a separate WAV file.'))
      media.preload='auto'
      media.src=asset.url?.startsWith('blob:')?asset.url:(url=URL.createObjectURL(asset.blob))
      Promise.all([resumed,worklet,ready,prepareCapture()]).then(async()=>{
        const clock=new CaptureClock(0)
        if(finished)return
        if(from+duration>media.duration+1/FPS)throw Error('The selection extends past the end of the video.')
        // Starting slightly early lets the decoder settle before the in-point.
        if(from>.25){
          const seek=new Promise(done=>media.onseeked=done)
          media.currentTime=from-.25
          await seek
          if(finished)return
        }
        src=context.createMediaElementSource(media)
        node=new AudioWorkletNode(context,'blood-range')
        node.onprocessorerror=()=>reject(Error('Local audio processing failed.'))
        node.port.onmessage=({data:{at,planes}})=>{
          if(finished||origin==null)return
          try{
            const pos=at-origin,n=planes[0].length
            if(pos+n<=0)return
            timeout()
            // Map captured sample indices into the same PCM clock used by
            // microphone recordings. Trim the first and last packets.
            const skip=Math.max(0,-pos),start=Math.max(0,pos)
            const frames=Math.min(n-skip,want-start)
            if(!audible)audible=planes.some(p=>p.subarray(skip,skip+Math.max(0,frames)).some(v=>Math.abs(v)>1/32768))
            if(frames>0)clock.add({
              timestamp:start*1e6/rate,sampleRate:rate,
              numberOfFrames:frames,numberOfChannels:planes.length,
              copyTo:(out,{planeIndex})=>out.set(planes[planeIndex].subarray(skip,skip+frames))
            },start*1000/rate)
            if(pos+n>=want){
              const result=clock.finish(duration*1000)
              // For indexing, silence is a valid checkpoint only when the
              // browser confirms that a real audio stream was decoded.
              if(interview&&result){
                if(result.sync.missing>.002||result.sync.offset>1/FPS||result.sync.tail>.002||
                    media.currentTime<from+duration-.15)
                  throw Error('Missing playback samples. Keep the tab active and retry this interval.')
                if(!audible&&(media.webkitAudioDecodedByteCount>0||media.audioTracks?.length||media.mozHasAudio))
                  audible=true
              }
              if(!result||!audible)throw Error('No audible samples in this range. Choose a different range or add a separate soundtrack.')
              progress('Audio ready',1)
              resolve(result.blob)
            }else if(!reported||start-reported>rate/5){
              progress('Reading audio locally at playback speed…',start/want)
              reported=start
            }
          }catch(err){reject(err)}
        }
        let reported=0,audible=false
        src.connect(node);node.connect(context.destination)
        media.onplaying=()=>{
          if(origin==null)origin=Math.round(rate*(context.currentTime+from-media.currentTime))
        }
        media.onwaiting=()=>{if(origin!=null&&!media.ended)reject(Error('Playback paused during extraction. Close other video players and retry.'))}
        await media.play()
      }).catch(reject)
    })
  }finally{
    finished=true;clearTimeout(timer)
    signal?.removeEventListener('abort',cancel)
    media.onwaiting=media.onplaying=media.onerror=media.onloadedmetadata=media.onseeked=null
    media.pause()
    if(node){node.port.onmessage=null;node.port.close();node.disconnect()}
    src?.disconnect()
    media.removeAttribute('src');media.load()
    if(url)URL.revokeObjectURL(url)
    await context.close().catch(()=>{})
  }
}
