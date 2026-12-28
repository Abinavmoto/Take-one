// Memory and storage adapter. Blood writes ISO sample tables and ALAC frames.
const OUT=2**22
export async function writer(bytes) {
  const module = await WebAssembly.instantiate(bytes, {})
  const e=module.instance.exports
  e.__wasm_call_ctors?.()
  const cap=2**21,src=e.blood_alloc(cap,16)>>>0,out=e.blood_alloc(OUT,16)>>>0
  if(!src||!out)throw Error('Cannot allocate the movie writer.')
  return (data,op)=>{
    if(data.byteLength>cap)throw Error('There are too many samples for a single export.')
    new Uint8Array(e.memory.buffer,src,data.byteLength).set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
    const n=e.isom_write(src,data.byteLength,out,OUT,op)
    if(!n)throw Error('Blood rejected the MP4 sample table.')
    return new Uint8Array(e.memory.buffer,out,n).slice()
  }
}
// Bytes kept between ftyp and mdat for the index, so it can precede the
// media. Covers 1 KiB of codec config, a key flag and size per frame, and
// AAC frames for the movie plus up to 8192 samples of encoder delay.
export function reserve(frames,fps){
  const audio=Math.ceil((frames*48000/fps+8192)/1024)
  return 5120+frames*8+audio*4
}
export function table(width,height,fps,config,video,audio,kind,space,delay){
  const entries=8+video.length+audio.length,bytes=new Uint8Array(entries*4+config.length)
  const words=new Uint32Array(bytes.buffer,0,entries)
  words.set([width,height,fps,video.length,kind,config.length,space,delay])
  words.set(video,8);words.set(audio,8+video.length)
  bytes.set(config,entries*4)
  return bytes
}
