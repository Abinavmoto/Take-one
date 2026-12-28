// Browser bindings for web/audio/capture. Blood owns the packet clock, sample
// conversion, interleaving, block boundaries, diagnostics and WAV header.
// Nothing runs on import: long-audio.js also imports this in an AudioWorklet.
let module,loading
export async function prepareCapture(binary){
  if(module)return
  loading??=(async()=>{
    if(!binary){
      const response=await fetch(new URL('./blood-capture.wasm',import.meta.url),{mode:'same-origin',credentials:'omit'})
      if(!response.ok)throw Error('Cannot load Blood capture.')
      binary=await response.arrayBuffer()
    }
    const code=await WebAssembly.compile(binary)
    const abi=WebAssembly.Module.exports(code)
    for(const name of ['blood_alloc','capture_begin','capture_packet','capture_write','capture_due','capture_finish','capture_issue','capture_meter','capture_wav','capture_relink'])
      if(!abi.some(x=>x.name===name))throw Error('Incompatible Blood capture module.')
    module=code
  })().catch(error=>{loading=null;throw error})
  return loading
}

const fields=28,inputSamples=192000*2,blockSamples=65536
function check(code){
  if(code===2)throw Error('Audio format changed during the take.')
  if(code===3)throw Error('Take exceeds the local audio size limit.')
  if(code)throw Error('Invalid audio packet.')
}

export class CaptureClock {
  constructor(startMs,limit=512*1024*1024){
    if(!module)throw Error('Blood capture unavailable. Reload the editor and try again.')
    const e=this.e=new WebAssembly.Instance(module,{}).exports
    e.__wasm_call_ctors?.()
    this.state=e.blood_alloc(fields*8,16)
    this.header=e.blood_alloc(44,16)
    this.input=e.blood_alloc(inputSamples*4,16)
    this.output=e.blood_alloc(blockSamples*2,16)
    if(!this.state||!this.header||!this.input||!this.output)throw Error('Cannot allocate recording buffers.')
    this.info=new Float64Array(e.memory.buffer,this.state,fields)
    this.planes=new Float32Array(e.memory.buffer,this.input,inputSamples)
    this.block=new Uint8Array(e.memory.buffer,this.output,blockSamples*2)
    this.parts=[]
    check(e.capture_begin(this.state,fields,startMs,limit))
  }
  get missingSeconds(){return this.info[6]}
  get level(){return this.e.capture_meter(this.state,fields)}
  get issue(){return this.e.capture_issue(this.state,fields,performance.now())}
  due(end){return this.e.capture_due(this.state,fields,end)}
  write(){
    for(;;){
      const bytes=this.e.capture_write(this.state,fields,this.input,inputSamples,this.output,blockSamples)
      if(!bytes)return
      if(bytes<0)throw Error('Blood capture buffer error.')
      this.parts.push(new Blob([this.block.subarray(0,bytes)]))
    }
  }
  add(frame,arrival=performance.now()){
    const n=frame.numberOfFrames
    // A device can disappear between read() and copyTo(). Commit a new
    // timestamp only after both planar transfers succeeded.
    frame.copyTo(this.planes.subarray(0,n),{format:'f32-planar',planeIndex:0})
    if(frame.numberOfChannels>1)frame.copyTo(this.planes.subarray(n,2*n),{format:'f32-planar',planeIndex:1})
    check(this.e.capture_packet(this.state,fields,frame.timestamp,arrival,frame.sampleRate,frame.numberOfChannels,n))
    this.write()
    return this.info[9]
  }
  finish(stopMs){
    check(this.e.capture_finish(this.state,fields,this.header,44,stopMs))
    const s=this.info
    if(!s[10])return null
    this.write()
    const header=new Uint8Array(this.e.memory.buffer,this.header,44)
    const blob=new Blob([header,...this.parts]).slice(0,s[10],'audio/wav')
    this.parts.length=0
    return {blob,sync:{
      clock:s[4]?'relative timestamps':'capture timestamps',sampleRate:s[0],packets:s[3],
      offset:s[5],missing:s[6],overlap:s[7],tail:s[8],longestGap:s[12],gapCount:s[13],
      missingSeconds:s[14],issue:this.issue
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
    get missingSeconds(){return clock?.missingSeconds??0},
    get issue(){return clock?.issue},
    get level(){return clock?.level},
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
              if(draining&&!clock.due(until))return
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
      if(!discard&&clock?.due(end)){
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

// Bind a browser File and decoded AudioBuffers to the Blood WAV checks.
// The reference is the original recording, including trimmed-out handles.
export async function replacementPlan(file,original){
  await prepareCapture()
  const e=new WebAssembly.Instance(module,{}).exports
  e.__wasm_call_ctors?.()
  const header=new Uint8Array(await file.slice(0,65536).arrayBuffer())
  const address=e.blood_alloc(65536,16)
  if(!address)throw Error('Cannot allocate WAV header.')
  new Uint8Array(e.memory.buffer,address,header.length).set(header)
  const expected=[original.sampleRate,original.length,original.numberOfChannels]
  function validate(result){
    if(result===2)throw Error('Choose a WAV with the original channel count ('+original.numberOfChannels+').')
    if(result===3)throw Error('This WAV is too short. Include the full take, even the trimmed sections.')
    if(result===4)throw Error('The source changed. Select the recording again.')
    if(result)throw Error('Choose a valid 16, 24 or 32-bit integer PCM WAV, up to 512 MiB and one hour.')
  }
  validate(e.capture_wav(address,header.length,file.size,...expected))
  return (decoded,clips,src)=>{
    const ptr=e.blood_alloc(clips.length*32,16)
    if(!ptr)throw Error('Cannot allocate replacement plan.')
    const rows=new Float64Array(e.memory.buffer,ptr,clips.length*4)
    clips.forEach((c,i)=>rows.set([Number(c.src===src),c.off,c.len,0],4*i))
    validate(e.capture_relink(ptr,rows.length,decoded.sampleRate,decoded.length,decoded.numberOfChannels,...expected))
    return clips.filter((_,i)=>rows[i*4+3])
  }
}
