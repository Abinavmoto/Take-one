// A stopped microphone and a late video frame are different problems.
// For microphone and shared audio, place each decoded packet on a common
// capture clock *before* editing. Never stretch speech to fill a timestamp gap.
const bounded=(n,a,b)=>Math.min(b,Math.max(a,n))
const as16=x=>bounded(Math.round(x*32768),-32768,32767)

function header(rate,channels,bytes){
  const b=new Uint8Array(44),v=new DataView(b.buffer)
  const str=(n,s)=>b.set(new TextEncoder().encode(s),n)
  str(0,'RIFF');str(8,'WAVEfmt ');str(36,'data')
  for(const [n,x] of [[4,bytes+36],[16,16],[24,rate],[28,rate*channels*2],[40,bytes]])v.setUint32(n,x,true)
  for(const [n,x] of [[20,1],[22,channels],[32,channels*2],[34,16]])v.setUint16(n,x,true)
  return b
}

// Hold a second of interleaved samples per chunk. Long gaps are zero-filled.
// Jump corrections use an absolute sample index, never cumulative rounding.
export class CaptureClock {
  constructor(startMs,limit=512*1024*1024){
    this.start=startMs
    this.limit=limit
    this.chunks=[]
    this.frames=0
    this.gap=0
    this.overlap=0
    this.delay=0
    this.packetCount=0
    this.used=0
  }
  add(frame,arrival=performance.now()){
    const rate=Math.round(frame.sampleRate),n=frame.numberOfFrames
    const channels=Math.min(2,frame.numberOfChannels)
    if(!Number.isFinite(frame.timestamp)||!n||!channels||rate<8000||rate>192000)throw Error('Invalid audio packet')
    if(!this.rate){
      this.rate=rate;this.channels=channels
      const stamp=frame.timestamp/1000
      // Some streams (including generated tracks) start at timestamp 0.
      // Only treat a timestamp near the performance clock as absolute.
      this.estimated=stamp<this.start-100||stamp>arrival+50
      this.zero=this.estimated?stamp:this.start
      this.tolerance=Math.max(1,Math.round(rate*.002))
      this.limitFrames=Math.max(0,Math.floor((this.limit-44)/(2*channels)))
    }
    if(this.rate!==rate||this.channels!==channels)throw Error('Audio format changed during the take.')
    const at=Math.round((frame.timestamp/1000-this.zero)*rate/1000)
    let delta=at-this.frames
    if(Math.abs(delta)<=this.tolerance&&this.packetCount)delta=0
    const skip=bounded(-delta,0,n)
    const start=this.frames+Math.max(0,delta)
    if(start+n-skip>this.limitFrames)throw Error('Take exceeds the local audio size limit.')
    if(delta>0){
      if(!this.packetCount)this.delay=delta
      else this.gap+=delta
    }
    this.overlap+=skip
    this.packetCount++
    if(skip===n)return 0
    if(!this.tmp||this.tmp.length<n)this.tmp=new Float32Array(n)
    const prev=this.frames
    this.frames=start+n-skip
    while(this.chunks.length*rate<this.frames)this.chunks.push(new Int16Array(rate*channels))
    for(let ch=0;ch<channels;ch++){
      frame.copyTo(this.tmp,{format:'f32-planar',planeIndex:ch})
      for(let i=skip,idx=start;i<n;){
        const second=Math.floor(idx/rate)
        const out=this.chunks[second],last=Math.min(n,i+(second+1)*rate-idx)
        for(let j=(idx-second*rate)*channels+ch;i<last;i++,idx++,j+=channels)out[j]=as16(this.tmp[i])
      }
    }
    this.used=(this.frames*channels*2)+44
    return (this.frames-prev)*2*channels
  }
  finish(stopMs){
    if(!this.frames)return null
    const {rate,channels}=this
    const target=Math.round(Math.max(0,stopMs-this.start)*rate/1000)
    const count=Math.min(target,this.limitFrames)
    if(!count)return null
    const bytes=count*channels*2
    const parts=[header(rate,channels,bytes)]
    for(let i=0;i*rate<count;i++){
      const size=Math.min(rate,count-i*rate)*channels
      // A stalled input contributes silence after its last known sample.
      parts.push(this.chunks[i]?.subarray(0,size)||new Int16Array(size))
    }
    const blob=new Blob(parts,{type:'audio/wav'})
    this.chunks.length=0
    return {blob,sync:{
      clock:this.estimated?'relative timestamps':'capture timestamps',sampleRate:rate,
      offset:this.delay/rate,missing:this.gap/rate,overlap:this.overlap/rate,
      tail:(count-this.frames)/rate,packets:this.packetCount
    }}
  }
}

// Stage timestamps while the main thread is occupied. MediaRecorder remains
// available on platforms where processors only support video or workers.
export function packetCapture(track,onBytes,onError){
  if(!globalThis.MediaStreamTrackProcessor||!globalThis.AudioData?.prototype.copyTo)return null
  let reader
  try{
    const processor=new MediaStreamTrackProcessor({track,maxBufferSize:512})
    reader=processor.readable.getReader()
  }catch{return null}
  let clock,stopped=false,draining=false,consuming,until
  return {
    // Count only gaps confirmed by the next timestamp. A delayed callback
    // alone does not mean the browser lost samples.
    get missingSeconds(){return clock?.rate ? clock.gap/clock.rate : 0},
    start(startMs){
      clock=new CaptureClock(startMs)
      const consume=async()=>{
        try{
          while(!stopped){
            const {value,done}=await reader.read()
            if(done)return
            try{
              if(stopped)return
              const bytes=clock.add(value)
              if(draining&&clock.frames>=Math.round((until-clock.start)*clock.rate/1000))return
              if(bytes&&!draining)onBytes(bytes)
            }finally{value.close()}
          }
        }catch(error){if(!stopped&&!draining)onError(error)}
      }
      consuming=consume()
    },
    async stop(end,discard){
      // The owner releases all device tracks immediately. A read already in
      // flight may still have a packet captured before Stop. Let it settle
      // before cancelling the reader. The common end always clips the WAV.
      draining=true;until=end
      if(!discard&&clock&&(!clock.frames||clock.frames<(end-clock.start)*clock.rate/1000)){
        let timer
        try{
          await Promise.race([consuming,new Promise(resolve=>timer=setTimeout(resolve,160))])
        }finally{clearTimeout(timer)}
      }
      stopped=true
      reader.cancel().catch(()=>{})
      const part=discard?null:clock?.finish(end)
      clock=null
      return part
    }
  }
}
