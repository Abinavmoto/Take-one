import {media,trackLevels} from './media.js'
import {readInterviewAudio} from './interview-audio.js'
import {all,duration,frameText,subtitles} from './edit.js'
import {render} from './render.js'
import {changeView,bindSource,fingerprint,get,put} from './interview-store.js'

// Keep one small stereo slice for preview. Batch jobs receive independent
// audio maps so rendering a second draft never changes playback of the first.
export async function draftAudio(p,{signal,progress,preview=false}={}){
  if(!p.interview)return
  const asset=media.get(p.shortSource.src)
  if(!asset?.blob||asset.interviewDigest!==p.interview.digest)throw Error('Open Interviews and relink the original video.')
  const inputs=new Map(media)
  for(const c of all(p))if(c.src&&!inputs.has(c.src))throw Error('Missing media for '+c.name+'. Reopen the original project.')
  const levels=trackLevels(p,inputs)
  const clips=p.tracks.flatMap(t=>levels.get(t)?t.clips:[]).filter(c=>c.src===asset.id&&c.volume>0)
  if(!clips.length||asset.audio)return inputs
  const begin=Math.min(...clips.map(c=>c.off)),end=Math.max(...clips.map(c=>c.off+c.len))
  const start=Math.max(0,begin-60),stop=Math.min(asset.len,end+60)
  let slice=asset.interviewAudio
  if(!slice||slice.start>begin||slice.end<end){
    if(stop-start>9000)throw Error('Keep the interview source span under 296 seconds or create separate drafts.')
    const {buffer}=await readInterviewAudio(asset,start,stop-start,{signal,progress})
    slice={start,end:stop,buffer}
  }
  if(preview){
    for(const a of media.values())delete a.interviewAudio
    asset.interviewAudio=slice
  }
  inputs.set(asset.id,{...asset,interviewAudio:slice})
  return inputs
}

export function outputJobs(rows,{aspect='tall',short=1080,mode='balanced'}={}){
  return rows.flatMap(({key,draft,revision})=>(aspect==='both'?['tall','wide']:[aspect]).map(view=>{
    const stamp=frameText(draft.shortSource.first).replaceAll(':','-')
    const name=[draft.shortSource.theme,stamp,revision.slice(0,12),view,short,mode].join('-')
    return {key:[key,revision,view,short,mode].join('/'),name,revision,view,short,mode,draft}
  }))
}
export const jsonBlob=value=>new Blob([JSON.stringify(value,null,2)],{type:'application/json'})
export function download(blob,name){
  const a=document.createElement('a')
  a.download=name;a.href=URL.createObjectURL(blob);a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
async function existing(dir,name){
  try{return await (await dir.getFileHandle(name)).getFile()}
  catch(e){if(e.name!=='NotFoundError')throw e}
}
async function write(dir,name,blob){
  const stream=await (await dir.getFileHandle(name,{create:true})).createWritable()
  try{await stream.write(blob);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}
}
export async function checkedReceipt(dir,receipt,signal){
  if(!receipt)return false
  const file=await existing(dir,receipt.file)
  return !!file&&file.size===receipt.bytes&&await fingerprint(file,{signal})===receipt.checksum
}
export function sidecars(job,receipt){
  const base=receipt.file.slice(0,-4)
  const draft=structuredClone(job.draft)
  changeView(draft,job.view==='tall')
  const srt=subtitles(draft)
  return [[base+'.json',jsonBlob({format:'take-one-draft-v1',receipt,draft})],
    ...(srt?[[base+'.srt',new Blob([srt],{type:'text/plain'})]]:[])]
}
export async function runBatch(jobs,asset,{dir,signal,progress=()=>{},onDownload,renderer=render}={}){
  const receipts=[]
  if(!jobs.length)throw Error('Approve at least one draft for export.')
  for(const [i,job] of jobs.entries()){
    signal?.throwIfAborted()
    const {name,key,view,mode,short,revision}=job
    const p=bindSource(job.draft,asset)
    changeView(p,view==='tall')
    const report=(msg,pct=0)=>progress((i+1)+' / '+jobs.length+' · '+msg,(i+pct)/jobs.length)
    report('Checking '+name)
    let receipt=dir&&await get('outputs',key)
    if(!dir||!await checkedReceipt(dir,receipt,signal)){
      let fileName=name+'.mp4',file
      if(dir){
        // Never replace an unverified movie, even if its filename matches.
        if(await existing(dir,fileName))fileName=name+'-'+crypto.randomUUID().slice(0,8)+'.mp4'
        file=await dir.getFileHandle(fileName,{create:true})
      }
      const audioSources=await draftAudio(p,{signal,progress:msg=>report(msg)})
      const out=await renderer(p,{mode,short,signal,file,audioSources,
        progress:m=>report('Rendering '+view+' · '+m.processed+' / '+m.frames,m.processed/m.frames)})
      const blob=file?await file.getFile():out.blob
      if(!blob?.size||blob.size!==out.bytes||out.frames!==duration(p))throw Error('Incomplete movie. Retry this export.')
      receipt={key,file:fileName,revision,view,mode,short,audio:out.audio,bytes:blob.size,frames:out.frames,
        source:asset.interviewDigest,sourceName:asset.name,
        ranges:all(p).filter(c=>c.src===asset.id).sort((a,b)=>a.start-b.start).map(c=>[c.off,c.off+c.len]),
        checksum:await fingerprint(blob)}
      if(dir)await put('outputs',key,receipt)
      else await onDownload(blob,receipt,sidecars(job,receipt))
    }else report('Verified '+receipt.file,1)
    if(dir)for(const [path,data] of sidecars(job,receipt))await write(dir,path,data)
    receipts.push(receipt)
  }
  if(dir)await write(dir,'take-one-'+crypto.randomUUID().slice(0,10)+'.json',jsonBlob(receipts))
  return receipts
}
