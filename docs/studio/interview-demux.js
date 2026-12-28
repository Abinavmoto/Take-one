// Bounded local random access. The FileReaderSync lives in the dedicated audio
// worker. Never map the entire video, or retain the video payload in the index.
function check(ok,reason='Invalid or unsupported container'){
  if(!ok)throw Error(reason)
}
export function fileReader(blob){
  const stream=new FileReaderSync()
  let offset=0,page=new Uint8Array(0)
  return (at,n)=>{
    check(Number.isSafeInteger(at)&&at>=0&&Number.isSafeInteger(n)&&n>0&&n<=32*1024**2&&at+n<=blob.size)
    if(at<offset||at+n>offset+page.length){
      page=new Uint8Array(stream.readAsArrayBuffer(blob.slice(at,at+Math.max(256*1024,n))))
      offset=at
      check(page.length>=n,'Source changed while reading')
    }
    return page.subarray(at-offset,at-offset+n)
  }
}
const text=data=>new TextDecoder().decode(data)
function vint(data,at,id=false){
  let mask=128,n=1
  while(mask&&!(data[at]&mask)){mask>>=1;n++}
  check(mask&&at+n<=data.length&&n<=(id?4:8))
  let value=id?data[at]:data[at]&(mask-1),unknown=!id&&value===mask-1
  for(let i=1;i<n;i++){
    value=value*256+data[at+i]
    unknown&&=data[at+i]===255
  }
  return [unknown?Infinity:value,n]
}
function webm(read,size){
  function* entries(start,end){
    while(start<end){
      const head=read(start,Math.min(12,end-start))
      const [tag,idLen]=vint(head,0,true),[length,n]=vint(head,idLen)
      const pos=start+idLen+n,next=length===Infinity?end:pos+length
      check(next<=end&&next>start)
      yield {tag,start,pos,next}
      start=next
    }
  }
  function uint({pos,next}){
    check(next-pos<=8)
    let v=0
    for(const byte of read(pos,next-pos))v=v*256+byte
    check(Number.isSafeInteger(v))
    return v
  }
  let scale=1e6,track,delay=0,channels=1,first,end
  for(const segment of entries(0,size)){
    if(segment.tag!==0x18538067)continue
    end=segment.next
    for(const {tag,start,pos,next} of entries(segment.pos,end)){
      if(tag===0x1549a966)for(const field of entries(pos,next)){
        if(field.tag===0x2ad7b1)scale=uint(field)
      }
      if(tag===0x1654ae6b)for(const item of entries(pos,next)){
        if(item.tag!==0xae)continue
        let num,type,name,preSkip=0,count=1
        for(const f of entries(item.pos,item.next)){
          if(f.tag===0xd7)num=uint(f)
          if(f.tag===0x83)type=uint(f)
          if(f.tag===0x86&&f.next-f.pos<32)name=text(read(f.pos,f.next-f.pos))
          if(f.tag===0x56aa)preSkip=uint(f)
          if(f.tag===0xe1)for(const v of entries(f.pos,f.next))if(v.tag===0x9f)count=uint(v)
        }
        if(type===2){
          check(!track&&name==='A_OPUS'&&num&&count>0&&count<=2,'Need one mono or stereo Opus track')
          track=num;delay=preSkip;channels=count
        }
      }
      if(tag===0x1f43b675){first=start;break}
    }
    break
  }
  check(first&&track&&scale)
  // Only visit audio blocks near the request. On resumption earlier clusters
  // can be skipped by their declared sizes, reading just the timestamp.
  const index=[]
  function* packets(from,to){
    let at=first
    for(const item of index){
      if(item.time>from-.15)break
      at=item.start
    }
    for(const {tag,start,pos,next} of entries(at,end)){
      if(tag!==0x1f43b675)continue
      let base
      for(const field of entries(pos,next)){
        if(field.tag===0xe7){
          base=uint(field)
          const time=(base*scale-delay)/1e9
          if(time>=to+.2)return
          if(!index.length||start>index.at(-1).start){
            check(index.length<100000)
            index.push({time,start})
          }
          if(time+32767*scale/1e9<from-.15)break
          continue
        }
        let block=field
        if(field.tag===0xa0){
          for(const v of entries(field.pos,field.next))if(v.tag===0xa1){block=v;break}
        }
        if(block.tag!==0xa3&&block.tag!==0xa1)continue
        const size=block.next-block.pos
        const head=read(block.pos,Math.min(size,11))
        const [num,n]=vint(head,0)
        if(num!==track)continue
        check(base!==undefined&&size>n+3&&size<65536&&!(head[n+2]&6),'Unsupported Opus block')
        const delta=(head[n]<<24>>16)+head[n+1]
        const time=((base+delta)*scale-delay)/1e9
        if(time>=to+.05)return
        if(time>=from-.15)yield {time,data:read(block.pos+n+3,size-n-3)}
      }
    }
  }
  return {config:{codec:'opus',sampleRate:48000,numberOfChannels:channels},packets}
}
export function audioStream(blob){
  const read=fileReader(blob)
  if(read(0,4)[0]===0x1a)return webm(read,blob.size)
  return mp4(read,blob.size)
}

// Plain ISO BMFF with one AAC-LC track. Skip mdat by size, including files
// with co64 offsets. Complex edits and fragmented sources use native playback.
function mp4(read,size){
  const view=data=>new DataView(data.buffer,data.byteOffset,data.length)
  function* boxes(get,start,end){
    while(start<end){
      const bytes=get(start,Math.min(16,end-start)),v=view(bytes),length=v.getUint32(0)
      const type=text(bytes.subarray(4,8))
      const pos=start+(length===1?16:8)
      const next=length===0?end:start+(length===1?Number(v.getBigUint64(8)):length)
      check(pos<=next&&next<=end)
      yield {type,pos,next}
      start=next
    }
  }
  let bytes
  for(const box of boxes(read,0,size)){
    if(box.type==='moov'){
      bytes=read(box.pos,box.next-box.pos)
      break
    }
  }
  check(bytes,'Movie metadata unavailable')
  const get=(at,n)=>bytes.subarray(at,at+n)
  const root={pos:0,next:bytes.length}
  const children=({pos,next})=>boxes(get,pos,next)
  function find(box,type){
    for(const b of children(box))if(b.type===type)return b
  }
  function box(parent,type){
    const b=find(parent,type)
    check(b,'Missing '+type)
    return b
  }
  function data({pos,next}){return view(get(pos,next-pos))}
  function scale(header){
    const v=data(header),rate=v.getUint32(v.getUint8(0)===1?20:12)
    check(rate)
    return rate
  }
  const movieRate=scale(box(root,'mvhd'))
  let track,media
  for(const b of children(root)){
    if(b.type!=='trak')continue
    const mdia=box(b,'mdia'),handler=data(box(mdia,'hdlr'))
    if(handler.getUint32(8)!==0x736f756e)continue // soun
    check(!track,'Multiple audio tracks')
    track=b;media=mdia
  }
  check(track,'Missing audio')
  const timescale=scale(box(media,'mdhd'))
  const table=box(box(media,'minf'),'stbl')
  check(!find(table,'ctts')&&!find(root,'mvex'),'Unsupported audio timing')
  let shift=0,leading=0
  const edit=find(track,'edts')
  if(edit){
    const list=data(box(edit,'elst')),long=list.getUint8(0)===1,count=list.getUint32(4)
    check(count===1||count===2,'Complex audio edits')
    for(let i=0;i<count;i++){
      const pos=8+(long?20:12)*i
      const duration=long?Number(list.getBigUint64(pos)):list.getUint32(pos)
      const time=long?Number(list.getBigInt64(pos+8)):list.getInt32(pos+4)
      check(list.getInt32(pos+(long?16:8))===65536)
      if(time===-1&&i===0&&count===2)shift=leading=duration/movieRate
      else{
        check(time>=0&&i===count-1)
        shift-=time/timescale
      }
    }
  }
  const description=box(table,'stsd')
  check(data(description).getUint32(4)===1)
  const sample=box({pos:description.pos+8,next:description.next},'mp4a')
  check(data(sample).getUint16(8)===0)
  const es=box({pos:sample.pos+28,next:sample.next},'esds')
  const stream=data(es)
  // Walk MPEG-4 descriptor lengths. Do not byte-search for a tag inside
  // the object size, flags or bitrate fields.
  function descriptor(at,tag,end){
    check(stream.getUint8(at++)===tag)
    let n=0,b
    for(let i=0;i<4;i++){
      b=stream.getUint8(at++);n=n*128+(b&127)
      if(!(b&128))break
    }
    check(!(b&128)&&n&&at+n<=end)
    return {at,end:at+n}
  }
  const obj=descriptor(4,3,stream.byteLength)
  check(!(stream.getUint8(obj.at+2)&224))
  const dec=descriptor(obj.at+3,4,obj.end)
  check(stream.getUint8(dec.at)===0x40)
  const asc=descriptor(dec.at+13,5,dec.end)
  const head=stream.getUint16(asc.at)
  const sampleRate=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000][(head>>7)&15]
  const numberOfChannels=(head>>3)&15
  check(asc.end-asc.at<=256&&head>>11===2&&sampleRate&&(numberOfChannels===1||numberOfChannels===2),'Need mono or stereo AAC-LC')
  const config={codec:'mp4a.40.2',sampleRate,numberOfChannels,description:bytes.slice(es.pos+asc.at,es.pos+asc.end)}
  const sizes=data(box(table,'stsz')),times=data(box(table,'stts')),chunks=data(box(table,'stsc'))
  const co64=find(table,'co64'),offsets=data(co64||box(table,'stco'))
  const fixedSize=sizes.getUint32(4),samples=sizes.getUint32(8)
  const numChunks=offsets.getUint32(4),chunkRuns=chunks.getUint32(4),timeRuns=times.getUint32(4)
  check(samples>0&&samples<=1600000&&numChunks>0&&numChunks<=samples&&chunkRuns&&timeRuns)
  check(chunks.getUint32(8)===1)
  // Two compact typed arrays let every later checkpoint binary-search by
  // presentation time. Packet payloads remain in the source file on disk.
  const positions=new Float64Array(samples),timestamps=new Float64Array(samples)
  const length=i=>fixedSize||sizes.getUint32(12+i*4)
  let sampleIndex=0,run=0
  for(let i=0;i<numChunks;i++){
    if(run+1<chunkRuns&&i+1===chunks.getUint32(8+(run+1)*12))run++
    const count=chunks.getUint32(12+run*12)
    check(count>0&&sampleIndex+count<=samples&&chunks.getUint32(16+run*12)===1)
    let offset=co64?Number(offsets.getBigUint64(8+i*8)):offsets.getUint32(8+i*4)
    for(let j=0;j<count;j++){
      const n=length(sampleIndex)
      check(n&&n<65536&&offset+n<=size)
      positions[sampleIndex++]=offset
      offset+=n
    }
  }
  check(sampleIndex===samples)
  let index=0,t=0
  for(let i=0;i<timeRuns;i++){
    const count=times.getUint32(8+i*8),delta=times.getUint32(12+i*8)
    check(count&&delta&&index+count<=samples)
    for(let j=0;j<count;j++,t+=delta)timestamps[index++]=t/timescale+shift
  }
  check(index===samples)
  function* packets(from,to){
    let a=0,b=samples
    while(a<b){
      const m=(a+b)>>1
      if(timestamps[m]<from-.25)a=m+1
      else b=m
    }
    for(let i=a;i<samples&&timestamps[i]<to+.05;i++)
      yield {time:timestamps[i],data:read(positions[i],length(i))}
  }
  return {config,packets,leading}
}
