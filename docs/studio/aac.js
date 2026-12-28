// AAC-LC for MP4: 48 kHz stereo, 192 kbps, raw access units.
// The browser encoder is used only when its start delay can be measured by
// decoding a click. Otherwise the Blood encoder runs, with a fixed 1024
// sample delay. The MP4 edit list removes the delay either way.
const RATE=48000,FRAME=1024,BITRATE=192000,CLICK=5000
const CONFIG={codec:'mp4a.40.2',sampleRate:RATE,numberOfChannels:2,bitrate:BITRATE}
const SPECIFIC=[0x11,0x90]

export async function encodeAAC(pcm,{browser=true}={}){
  const samples=new Int16Array(pcm)
  if(browser){
    const result=await viaBrowser(samples).catch(()=>null)
    if(result)return result
  }
  return viaBlood(samples)
}
const stamp=i=>Math.round(i*1e6/RATE)
async function browserPackets(samples,frames){
  const packets=[]
  let failure,foreign=false
  const encoder=new AudioEncoder({error:e=>failure=e,output(chunk,meta){
    const description=meta?.decoderConfig?.description
    if(description){
      const bytes=new Uint8Array(ArrayBuffer.isView(description)?description.buffer.slice(description.byteOffset,description.byteOffset+description.byteLength):description)
      if(bytes.length!==2||bytes[0]!==SPECIFIC[0]||bytes[1]!==SPECIFIC[1])foreign=true
    }
    const packet=new Uint8Array(chunk.byteLength);chunk.copyTo(packet);packets.push(packet)
  }})
  try{
    encoder.configure(CONFIG)
    const step=4096
    for(let i=0;i<frames&&!failure;i+=step){
      const n=Math.min(step,frames-i),data=new Int16Array(n*2)
      data.set(samples.subarray(i*2,Math.min(samples.length,(i+n)*2)))
      const audio=new AudioData({format:'s16',sampleRate:RATE,numberOfChannels:2,numberOfFrames:n,timestamp:stamp(i),data})
      encoder.encode(audio);audio.close()
      while(encoder.encodeQueueSize>8&&!failure)await new Promise(r=>setTimeout(r,1))
    }
    await encoder.flush()
  }finally{if(encoder.state!=='closed')encoder.close()}
  return failure||foreign||packets.some(p=>!p.length||p.length>6144)?null:packets
}
async function decodedLeft(packets){
  const parts=[]
  let failure
  const decoder=new AudioDecoder({error:e=>failure=e,output(data){
    const left=new Float32Array(data.numberOfFrames)
    data.copyTo(left,{planeIndex:0,format:'f32-planar'})
    parts.push(left);data.close()
  }})
  try{
    decoder.configure({...CONFIG,description:new Uint8Array(SPECIFIC)})
    packets.forEach((data,i)=>decoder.decode(new EncodedAudioChunk({type:'key',timestamp:stamp(i*FRAME),duration:stamp(FRAME),data})))
    await decoder.flush()
  }finally{if(decoder.state!=='closed')decoder.close()}
  if(failure)return null
  const out=new Float32Array(parts.reduce((n,p)=>n+p.length,0))
  let at=0
  for(const p of parts){out.set(p,at);at+=p.length}
  return out
}
// Platform encoders prime with different sample counts (Apple uses 2112).
async function measureDelay(){
  const probe=new Int16Array(16*FRAME*2)
  probe[CLICK*2]=probe[CLICK*2+1]=24000
  const packets=await browserPackets(probe,16*FRAME)
  const left=packets&&await decodedLeft(packets)
  if(!left)return null
  let peak=0
  for(let i=1;i<left.length;i++)if(Math.abs(left[i])>Math.abs(left[peak]))peak=i
  const delay=peak-CLICK
  return Math.abs(left[peak])>.2&&delay>=0&&delay<=8192?delay:null
}
async function viaBrowser(samples){
  if(!self.AudioEncoder||!self.AudioDecoder)return null
  if(!(await AudioEncoder.isConfigSupported(CONFIG)).supported)return null
  const delay=await measureDelay()
  if(delay===null)return null
  const count=Math.ceil((samples.length/2+delay)/FRAME)
  const packets=await browserPackets(samples,count*FRAME)
  if(!packets||packets.length<count)return null
  return {packets:packets.slice(0,count),delay,encoder:'browser'}
}
async function viaBlood(samples){
  const r=await fetch(new URL('./blood-aac.wasm',import.meta.url))
  if(!r.ok)throw Error('Cannot load the AAC encoder. Reload the studio.')
  const {instance}=await WebAssembly.instantiate(await r.arrayBuffer(),{})
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const slots=e.aac_slots(),batch=64
  const state=e.blood_alloc(slots*4,16)>>>0,input=e.blood_alloc(batch*FRAME*4,16)>>>0
  const output=e.blood_alloc(batch*1536,16)>>>0,sizes=e.blood_alloc(batch*4,16)>>>0
  if(!state||!input||!output||!sizes||e.aac_begin(state,slots,BITRATE))throw Error('Cannot start the AAC encoder.')
  const count=Math.ceil(samples.length/2/FRAME)+1,packets=[]
  for(let f=0;f<count;f+=batch){
    const n=Math.min(batch,count-f)
    const pcm=new Int16Array(e.memory.buffer,input,n*FRAME*2)
    pcm.fill(0)
    pcm.set(samples.subarray(f*FRAME*2,(f+n)*FRAME*2))
    const bytes=e.aac_encode(state,slots,input,n*FRAME*2,output,n*1536,sizes,n)
    if(!bytes)throw Error('The AAC encoder stopped at frame '+f+'.')
    const lengths=new Uint32Array(e.memory.buffer,sizes,n).slice()
    const data=new Uint8Array(e.memory.buffer,output,bytes).slice()
    let at=0
    for(const length of lengths){packets.push(data.subarray(at,at+length));at+=length}
  }
  return {packets,delay:1024,encoder:'Blood'}
}
