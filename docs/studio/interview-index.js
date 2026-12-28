import {FPS} from './edit.js'
import {openSpeechSession,speechPackVersion} from './transcribe-engine.js'

const core=120*FPS,pad=3*FPS,maxLength=8*3600*FPS
const validFrame=Number.isSafeInteger

// Source frames are absolute and half-open. Do not include theme, caption
// width or delivery settings in this key. They never change recognition.
export function speechKey(digest,language='en'){
  if(!digest)throw Error('Check the source file before indexing.')
  return JSON.stringify(['speech-v2',digest,language,speechPackVersion(language),
    'default-track/energy-v1/reader-v1',FPS,core,pad])
}

export function interviewWindows(len){
  if(!validFrame(len)||len<1||len>maxLength)throw Error('Use an interview up to eight hours long.')
  return Array.from({length:Math.ceil(len/core)},(_,i)=>{
    const start=i*core,end=Math.min(len,start+core)
    return {start,end,from:Math.max(0,start-pad),to:Math.min(len,end+pad)}
  })
}

// Each record is the entire completed checkpoint. There is no separate cursor
// to advance, and a failed or cancelled transaction cannot mark progress.
function transaction(mode,op){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('take-one-interview-speech',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('windows',{keyPath:['key','window.start']})
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('windows',mode)
        const request=op(tx.objectStore('windows'))
        tx.onabort=()=>reject(request.error||tx.error||Error('Could not save the interview checkpoint.'))
        tx.oncomplete=()=>resolve(request.result)
      }catch(error){reject(error)}
      finally{db.close()}
    }
  })
}
const allFor=key=>IDBKeyRange.bound([key,0],[key,maxLength])
const storage={
  read:key=>transaction('readonly',store=>store.getAll(allFor(key))),
  write:row=>transaction('readwrite',store=>store.put(row)),
  clear:key=>transaction('readwrite',store=>store.delete(allFor(key))),
  // A Web Lock belongs to this page, so the browser also releases it on
  // crash or reload. No wall-clock timeout can steal a slow writer's job.
  exclusive(key,run){
    if(!navigator.locks)throw Error('Open Studio on localhost or HTTPS with Web Locks enabled.')
    return navigator.locks.request('take-one/speech/'+key,{ifAvailable:true},lock=>{
      if(!lock)throw Error('This interview is being indexed in another tab. Pause it there before continuing.')
      return run()
    })
  }
}

async function checksum(key,window){
  const bytes=new TextEncoder().encode(JSON.stringify([key,window]))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
function validWindow(w){
  if(!w||!validFrame(w.start)||w.start<0||w.start%core||
    !validFrame(w.end)||w.end<=w.start||w.end>Math.min(maxLength,w.start+core)||
    !validFrame(w.from)||w.from!==Math.max(0,w.start-pad)||
    !validFrame(w.to)||w.to<w.end||w.to>Math.min(maxLength,w.end+pad)||
    !Array.isArray(w.words)||w.words.length>16000)return false
  let prev=w.from
  for(const word of w.words){
    if(!word||!validFrame(word.start)||!validFrame(word.end)||word.start<prev||
      word.end<=word.start||word.end>w.to||typeof word.text!=='string'||!word.text.trim()||
      (word.score!=null&&!Number.isFinite(word.score)))return false
    prev=word.end
  }
  return true
}

export async function loadWindows(key,db=storage){
  const rows=await db.read(key)
  const results=await Promise.all(rows.map(async row=>{
    if(row?.key===key&&validWindow(row.window)&&row.hash===await checksum(key,row.window))return row.window
  }))
  return results.filter(Boolean).sort((a,b)=>a.start-b.start)
}

export function deleteWindows(key,db=storage){
  return db.exclusive(key,()=>db.clear(key))
}

// Prefer the previous channel if the two are reasonably close. A silent or
// much quieter channel may indicate that the recording switched microphones.
function measure(buffer,len,preferred){
  if(buffer?.sampleRate!==48000||buffer.length!==len*48000/FPS||!buffer.numberOfChannels)
    throw Error('The reader did not return the complete 48 kHz interval.')
  const levels=[]
  for(let c=0;c<Math.min(2,buffer.numberOfChannels);c++){
    const data=buffer.getChannelData(c)
    let level=0
    for(let i=0;i<data.length;i++)level+=data[i]*data[i]
    if(!Number.isFinite(level))throw Error('Invalid audio data in this interval.')
    levels.push(level)
  }
  const peak=Math.max(...levels)
  const channel=levels[preferred]>=peak/16?preferred:levels.indexOf(peak)
  return {silent:peak===0,channel,channelChanged:peak>0&&preferred!=null&&preferred!==channel}
}

// Opus may leave a one-LSB floor with floating point rounding error.
// Skip only sustained digital silence. Leave a half-second of context on
// either side, and use absolute source offsets so no skipped time ripples.
export function speechSpans(data,from){
  const frame=48000/FPS,guard=FPS/2,len=data.length/frame
  const spans=[]
  let first=null,last=null
  function flush(){
    const off=Math.max(0,first-guard),end=Math.min(len,last+1+guard)
    spans.push({id:'speech-'+(from+off),off,start:from+off,len:end-off})
  }
  for(let f=0;f<len;f++){
    const stop=(f+1)*frame
    let j=f*frame
    while(j<stop&&Math.abs(data[j])<=1.01/32768)j++
    if(j===stop)continue
    if(last!=null&&f-last-1>=3*FPS){flush();first=null}
    first??=f
    last=f
  }
  if(first!=null)flush()
  return spans
}

export async function indexInterview(asset,{
  key,language='en',files=[],signal=new AbortController().signal,shouldPause=()=>false,
  progress=()=>{},onWindow=()=>{}
}={}, {db=storage,open=openSpeechSession,audio}={}){
  signal.throwIfAborted()
  if(!key)throw Error('Check the source file before indexing.')
  const plan=interviewWindows(asset.len)
  return db.exclusive(key,async()=>{
    const verified=await loadWindows(key,db)
    const windows=verified.filter(w=>{
      const expected=plan[w.start/core]
      return expected&&expected.end===w.end&&expected.to===w.to
    })
    const saved=new Map(windows.map(w=>[w.start,w]))
    const failures=[]
    let session,preferred,paused=false
    let done=windows.reduce((n,w)=>n+w.end-w.start,0)
    let elapsed=0,processed=0
    const remaining=()=>{
      if(processed<3||done===asset.len)return ''
      const mins=Math.ceil(elapsed/processed*(asset.len-done)/core/60000)
      return ' · about '+Math.max(1,mins)+' min left'
    }
    try{
      for(const [i,span] of plan.entries()){
        signal.throwIfAborted()
        const {start,end,from,to}=span
        const cached=saved.get(start)
        if(cached){
          if(!cached.silent)preferred=cached.channel
          continue
        }
        if(shouldPause()){paused=true;break}
        audio??=await import('./interview-audio.js')
        const began=performance.now()
        const report=(message,fraction=0)=>progress(
          (i+1)+'/'+plan.length+' · '+message+remaining(),
          (done+(end-start)*Math.max(0,Math.min(.99,fraction)))/asset.len)
        let result
        for(let attempt=0;attempt<3;attempt++){
          signal.throwIfAborted()
          if(attempt)report('Retrying interval '+attempt+'/2')
          let loading=false,recognizing=false
          try{
            // No references to this buffer escape the current iteration.
            const {buffer,reader}=await audio.readInterviewAudio(asset,from,to-from,
              {signal,progress:(msg,f)=>report(msg,.3*f)})
            signal.throwIfAborted()
            const info=measure(buffer,to-from,preferred)
            const clips=info.silent?[]:speechSpans(buffer.getChannelData(info.channel),from)
            info.silent=!clips.length
            let words=[],cues=[]
            if(!info.silent){
              if(!session){
                loading=true
                session=await open({language,files,signal,progress:msg=>report(msg,.3)})
                loading=false
              }
              const sources=clips.map(clip=>({clip,buffer,channel:info.channel}))
              recognizing=true
              const recognized=await session.run(sources,
                {width:28,progress:(msg,f)=>report(reader+' · '+msg,.3+.69*f)})
              words=recognized.words
              cues=recognized.cues.map(({start,len})=>({start,len}))
            }
            const window={...span,...info,words,cues,reader}
            if(!validWindow(window))throw Error('Invalid word timestamps. Check this interval.')
            result=window
            break
          }catch(error){
            signal.throwIfAborted()
            // A missing model, blocked access or quota error cannot be
            // repaired by marching through the rest of the interview.
            if(loading||['AbortError','QuotaExceededError','NotAllowedError','SecurityError'].includes(error.name))throw error
            if(recognizing){session.close();session=null}
            if(attempt===2)failures.push({start,end,error:error.message||String(error)})
          }
        }
        if(!result)continue
        const hash=await checksum(key,result)
        signal.throwIfAborted()
        await db.write({key,hash,window:result})
        windows.push(result)
        if(!result.silent)preferred=result.channel
        done+=end-start
        elapsed+=performance.now()-began
        processed++
        await onWindow(result)
        progress(windows.length+'/'+plan.length+' saved · '+result.reader+remaining(),done/asset.len)
      }
      signal.throwIfAborted()
      return {windows:windows.sort((a,b)=>a.start-b.start),failures,paused}
    }finally{
      session?.close()
      audio?.closeInterviewAudio?.(asset)
    }
  })
}
