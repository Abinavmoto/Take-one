// Optional local operating-system transport. The browser's existing timeline
// compositor supplies exact RGBA frames. Blood performs native AVC encoding
// and selects the AVC level; the established Blood MP4 mux remains unchanged.
const protocol='take-one-studio-avc/2'
const endpoint='/__takeone/native'
const limit=128*1024**2
export const isNativeMode=mode=>mode==='native'||mode==='native-compressed'
const loopback=()=>location.protocol==='http:'&&location.hostname==='127.0.0.1'

export async function nativeCapability(){
  if(!loopback())return null
  try{
    const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(3000)})
    if(!response.ok)return null
    const status=await response.json()
    return status.protocol===protocol&&status.available===true&&
      status.maxGroupBytes===limit&&status.maxFrames===1800?status:null
  }catch{return null}
}

// Two in-flight, ordered requests; each group contains at most 128 MiB
// of exact RGBA frames. Native encoding never performs user-defined commands.
export function nativeGroupEncoder({width,height,mode,tryCache=false,onGroup}){
  if(!loopback()||!isNativeMode(mode))throw Error('The native encoder is only available from the local Studio launcher.')
  const size=width*height*4
  const groupLimit=Math.min(30,Math.floor(limit/size))
  if(groupLimit<1)throw Error('Unsupported native picture size.')
  const controller=new AbortController()
  const queued=[]
  let group=[],sequence=0,complete=0,count=0,rawBytes=0,transferBytes=0,gzipGroups=0,cachedGroups=0,cachedFrames=0,lookupGroups=0,lookupHits=0
  const headers=(frames,more={})=>({
    'Content-Type':'application/octet-stream',
    'X-TakeOne-Native':protocol,
    'X-TakeOne-Width':String(width),'X-TakeOne-Height':String(height),
    'X-TakeOne-Frames':String(frames),...more
  })
  async function request(path,body,h,max){
    const response=await fetch(endpoint+path,{method:'POST',headers:h,body,signal:controller.signal})
    if(path==='/lookup'&&response.status===404)return null
    if(!response.ok){
      let value
      try{value=await response.json()}catch{}
      throw Error(value?.error||'Native Blood export failed. Retry with a browser encoder.')
    }
    const length=Number(response.headers.get('Content-Length'))
    if(response.headers.get('Content-Type')!=='application/octet-stream'||
      !Number.isSafeInteger(length)||length<=0||length>max)throw Error('Invalid native Blood response.')
    if((path==='/avc'||path==='/lookup')&&response.headers.get('X-TakeOne-Cache')==='hit'){cachedGroups++;cachedFrames+=Number(h['X-TakeOne-Frames'])}
    const bytes=new Uint8Array(await response.arrayBuffer())
    if(bytes.length!==length)throw Error('Incomplete native Blood response.')
    return bytes
  }
  function submit(){
    if(!group.length)return
    const frames=group.length,id=sequence++%2
    const body=new Blob(group,{type:'application/octet-stream'})
    group=[]
    const promise=(async()=>{
      const payload=body,transport='raw'
      rawBytes+=body.size
      const modeHeaders={'X-TakeOne-Alternate':String(id),'X-TakeOne-Mode':mode==='native-compressed'?'balanced':'exact'}
      // A prior native export can reuse a verified cached group by its exact
      // RGBA digest, avoiding uploading those raw/gzip pixels a second time.
      if(tryCache&&globalThis.crypto?.subtle){
        const digest=await crypto.subtle.digest('SHA-256',await body.arrayBuffer())
        controller.signal.throwIfAborted()
        lookupGroups++;transferBytes+=digest.byteLength
        const cached=await request('/lookup',digest,headers(frames,modeHeaders),limit)
        if(cached){lookupHits++;return cached}
      }
      // The loopback bridge accepts gzip for compatible clients, but the
      // browser uses raw transfer by default: compressing gigabytes in the
      // worker was slower than the pipe on the measured local HD timeline.
      transferBytes+=payload.size
      return request('/avc',payload,headers(frames,{
        ...modeHeaders,'X-TakeOne-Transport':transport
      }),limit)
    })()
    promise.catch(()=>{}) // The earlier request may fail first.
    queued.push({frames,promise})
  }
  async function drain(){
    const {frames,promise}=queued.shift()
    const bytes=await promise
    const table=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    let at=0
    const samples=[]
    for(let i=0;i<frames;i++){
      if(at+5>bytes.length)throw Error('Native Blood returned an incomplete frame.')
      const n=table.getUint32(at)+4
      if(n<5||n>bytes.length-at||(bytes[at+4]&31)!==(i===0?5:1))
        throw Error('Native Blood returned an invalid frame group.')
      samples.push({bytes:bytes.subarray(at,at+n),key:i===0})
      at+=n
    }
    if(at!==bytes.length)throw Error('Native Blood returned extra frame data.')
    await onGroup(samples)
    complete+=frames
  }
  return {
    async frame(pixels){
      if(pixels.byteLength!==size||++count>1800)throw Error('Invalid native timeline frame.')
      controller.signal.throwIfAborted()
      group.push(pixels)
      if(group.length===groupLimit){
        submit()
        if(queued.length===2)await drain()
      }
      return complete
    },
    async finish(video){
      submit()
      while(queued.length)await drain()
      if(!count||complete!==count||video.length!==count)throw Error('Native Blood timeline is incomplete.')
      const table=new ArrayBuffer(video.length*4),view=new DataView(table)
      video.forEach((n,i)=>view.setUint32(i*4,n,true))
      return request('/config',table,headers(video.length),128)
    },
    cancel(){controller.abort();group=[]},
    get groups(){return sequence},
    get completed(){return complete},
    get transport(){return {rawBytes,transferBytes,gzipGroups,cachedGroups,cachedFrames,lookupGroups,lookupHits}}
  }
}
