// Bounded forward decoding for local VP8/9 WebM. Other containers, laced
// blocks, unsupported codecs and malformed inputs use the normal video reader.
function packets(bytes){
  function vint(at,id=false){
    let mask=128,n=1
    while(mask && !(bytes[at]&mask)){mask>>=1;n++}
    if(!mask||at+n>bytes.length||n>(id?4:8))throw Error('Invalid EBML integer')
    let value=id?bytes[at]:bytes[at]&(mask-1),unknown=value===mask-1
    for(let i=1;i<n;i++){value=value*256+bytes[at+i];unknown&&=bytes[at+i]===255}
    return [id||!unknown?value:Infinity,at+n]
  }
  function each(start,end,visit){
    while(start<end){
      const [tag,offset]=vint(start,true),[size,pos]=vint(offset)
      const next=size===Infinity?end:pos+size
      if(next>end||pos>end)throw Error('Invalid EBML bounds')
      visit(tag,pos,next)
      start=next
    }
  }
  function uint(start,end){
    let value=0
    if(end-start>8)throw Error('Invalid EBML number')
    for(;start<end;start++)value=value*256+bytes[start]
    return value
  }
  const chunks=[]
  let scale=1e6,track,codec
  each(0,bytes.length,(id,left,right)=>{
    if(id!==0x18538067)return
    each(left,right,(tag,a,b)=>{
      if(tag===0x1549a966)each(a,b,(key,x,y)=>{if(key===0x2ad7b1)scale=uint(x,y)})
      if(tag===0x1654ae6b)each(a,b,(key,x,y)=>{
        if(key!==0xae)return
        let num,type,name
        each(x,y,(field,s,t)=>{
          if(field===0xd7)num=uint(s,t)
          if(field===0x83)type=uint(s,t)
          if(field===0x86&&t-s<=16)name=new TextDecoder().decode(bytes.subarray(s,t))
        })
        if(type===1){
          if(track)throw Error('Multiple video streams')
          track=num
          codec=({V_VP8:'vp8',V_VP9:'vp09.00.51.08'})[name]
        }
      })
      if(tag!==0x1f43b675)return
      let base=0
      each(a,b,(key,x,y)=>{
        if(key===0xe7)base=uint(x,y)
        if(key===0xa0){
          each(x,y,(id,s)=>{if(id===0xa1&&vint(s)[0]===track)throw Error('Grouped video needs native decoder')})
        }
        if(key!==0xa3)return
        const [number,s]=vint(x)
        if(number!==track)return
        if(s+3>=y||(bytes[s+2]&6)||chunks.length>=300000)throw Error('Unsupported block')
        const delta=(bytes[s]<<24>>16)+bytes[s+1]
        const timestamp=Math.round((base+delta)*scale/1000)
        if(!Number.isSafeInteger(timestamp)||timestamp<(chunks.at(-1)?.timestamp??0))throw Error('Invalid timecode')
        chunks.push({timestamp,type:bytes[s+2]&128?'key':'delta',data:bytes.subarray(s+3,y)})
      })
    })
  })
  if(!codec||chunks[0]?.type!=='key')throw Error('Unsupported WebM')
  return {codec,chunks}
}
function reader({codec,chunks}){
  let pending=0,decoder,cursor=0,queue=[],current,failed,wake,finished,last=-1
  function close(){
    if(decoder&&decoder.state!=='closed')decoder.close()
    for(const frame of queue)frame.close()
    queue=[];current?.close();current=null
  }
  function reset(time){
    close()
    cursor=0
    for(let i=1;i<chunks.length&&chunks[i].timestamp<=time;i++)if(chunks[i].type==='key')cursor=i
    finished=false
    pending=0
    decoder=new VideoDecoder({output:frame=>{pending--;queue.push(frame);wake?.()},error:e=>{failed=e;wake?.()}})
    decoder.configure({codec,optimizeForLatency:true})
  }
  async function frameAt(frame){
    const time=Math.round(frame*1e6/30)+500
    if(!decoder||time<last||time-last>4000000)reset(time)
    last=time
    while(true){
      if(failed)throw failed
      while(queue.length&&(!current||queue[0].timestamp<=time)){
        current?.close();current=queue.shift()
      }
      if(queue.length||finished)return current
      if(cursor===chunks.length){await decoder.flush();finished=true;continue}
      while(pending<12&&cursor<chunks.length){pending++;decoder.decode(new EncodedVideoChunk(chunks[cursor++]))}
      // Wait for the first frame in each batch. A stalled driver falls back
      // to seek-based decoding instead of blocking the entire render.
      if(!queue.length)await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('No video output')),12000)
        wake=()=>{clearTimeout(timer);wake=null;resolve()}
      })
    }
  }
  return {frameAt,close}
}
export function videoPool(){
  const sources=new Map()
  let count=0,used=0
  async function get(asset,frame,index=0){
    if(typeof VideoDecoder==='undefined'||!asset.blob||!(/webm/i.test(asset.blob.type)||/\.webm$/i.test(asset.name)))return null
    if(!sources.has(asset)){
      if(used+asset.blob.size>192*1024**2)return null
      used+=asset.blob.size
      sources.set(asset,{ready:asset.blob.arrayBuffer().then(b=>packets(new Uint8Array(b))).catch(()=>null),readers:[]})
    }
    const src=sources.get(asset)
    const data=await src.ready
    if(!data||src.failed)return null
    try{
      const stream=src.readers[index]??=reader(data)
      const result=await stream.frameAt(frame)
      if(result)count++
      return result
    }catch(error){
      console.warn('Using native video reader.',error.message)
      src.failed=true
      return null
    }
  }
  return {get,get decoded(){return count},close(){for(const s of sources.values())for(const r of s.readers)r?.close();sources.clear()}}
}
