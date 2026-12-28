import {media,trackLevels} from './media.js'
import {readInterviewAudio} from './interview-audio.js'
import {openDelivery} from './delivery.js'
import {all,frameText,subtitles} from './edit.js'
import {render} from './render.js'
import {changeView,bindSource,fingerprint,get,put,hashText} from './interview-store.js'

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
  return rows.flatMap(({key,draft,revision,version})=>(aspect==='both'?['tall','wide']:[aspect]).map(view=>{
    const stamp=frameText(draft.shortSource.first).replaceAll(':','-')
    const name=[draft.shortSource.theme,stamp,revision.slice(0,12),view,short,mode].join('-')
    return {key:[key,revision,view,short,mode].join('/'),draftKey:key,name,revision,version,view,short,mode,draft}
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
  const engine=await openDelivery()
  const evidence=await observed(engine,dir,receipt,receipt,signal)
  return engine.decide(...evidence,'','')===2
}
export function sidecars(job,receipt){
  const base=receipt.file.slice(0,-4)
  const draft=structuredClone(job.draft)
  changeView(draft,job.view==='tall')
  const srt=subtitles(draft)
  return [[base+'.json',jsonBlob({format:'take-one-draft-v1',receipt,draft})],
    ...(srt?[[base+'.srt',new Blob([srt],{type:'text/plain'})]]:[])]
}
// Read the reviewed version again for every item, including after a long
// render. An open queue in another tab can outlive an approval.
async function review(engine,job){
  if(typeof indexedDB==='undefined')return // in-memory renderer without a browser store
  const [head,approved]=await Promise.all([get('drafts',job.draftKey),get('outputs','review/'+job.draftKey)])
  const snapshot=p=>hashText(JSON.stringify(p))
  if(!engine.review([job.revision,await snapshot(job.draft),head?.revision,await snapshot(head?.draft),approved],
      job.version??1,head?.version??1))throw Error('A draft or its approval changed. Review the latest version before exporting.')
}
function plan(engine,p,asset,job){
  const clips=[]
  for(const [i,t] of p.tracks.entries())for(const c of t.clips){
    const source=c.src===asset.id
    const flags=+source|(c.kind==='text')<<1|t.hidden<<2|!!c.motion<<3|
      (c.motion?.kind==='title')<<4|c.motion?.decorative<<5
    clips.push(i,c.start,c.len,c.off,source?asset.len:c.max,flags)
  }
  const {out,code}=engine.plan(clips,job.short,['wide','tall'].indexOf(job.view),['balanced','blood','compact'].indexOf(job.mode))
  if(code!==1)throw Error(['Check the export preset and timeline.','','Check clip and caption boundaries.',
    'This draft no longer contains its original recording.'][code])
  const [width,height,frames,captions]=out
  const ranges=[]
  for(let i=4;i<out.length&&out[i+1];i+=2)ranges.push([out[i],out[i+1]])
  return {width,height,frames,captions,ranges}
}
async function freeName(engine,dir,name){
  if(!engine.stem(name))throw Error('Choose a portable output name.')
  let stem=name
  while(dir){
    const files=await Promise.all(['.mp4','.json','.srt'].map(ext=>existing(dir,stem+ext)))
    const status=engine.stem(stem,...files.map(Boolean))
    if(status===1)break
    if(!status)throw Error('Choose a shorter output name.')
    stem=name+'-'+crypto.randomUUID().slice(0,8)
  }
  return stem+'.mp4'
}
// Older receipts have view and resolution but omit explicit dimensions.
const identity=(r,planned)=>JSON.stringify([r.key,r.source,r.revision,r.view,r.short,r.mode,
  r.width??planned.width,r.height??planned.height,r.frames,r.ranges])
async function observed(engine,dir,receipt,planned,signal){
  if(typeof receipt?.file!=='string'||!receipt.file.endsWith('.mp4')||!engine.stem(receipt.file.slice(0,-4)))return ['','','','']
  const file=await existing(dir,receipt.file)
  return [identity(planned,planned),identity(receipt,planned),JSON.stringify([receipt.bytes,receipt.checksum]),
    file?JSON.stringify([file.size,await fingerprint(file,{signal})]):'']
}
export async function runBatch(jobs,asset,{dir,signal,progress=()=>{},onDownload,renderer=render}={}){
  const receipts=[]
  if(!jobs.length)throw Error('Approve at least one draft for export.')
  const engine=await openDelivery()
  for(const [i,job] of jobs.entries()){
    signal?.throwIfAborted()
    const {name,key,view,mode,short,revision}=job
    const report=(msg,pct=0)=>progress((i+1)+' / '+jobs.length+' · '+msg,(i+pct)/jobs.length)
    report('Checking '+name)
    await review(engine,job)
    const p=bindSource(job.draft,asset)
    changeView(p,view==='tall')
    const planned={key,revision,view,mode,short,source:asset.interviewDigest,sourceName:asset.name,
      ...plan(engine,p,asset,job)}
    let receipt=dir&&await get('outputs',key)
    const evidence=await observed(engine,dir,receipt,planned,signal)
    const action=engine.decide(...evidence,'','')
    if(action===1){
      const fileName=await freeName(engine,dir,name)
      const audioSources=await draftAudio(p,{signal,progress:msg=>report(msg)})
      signal?.throwIfAborted()
      const file=dir&&await dir.getFileHandle(fileName,{create:true})
      const out=await renderer(p,{mode,short,signal,file,audioSources,
        progress:m=>report('Rendering '+view+' · '+m.processed+' / '+m.frames,m.processed/m.frames)})
      const blob=file?await file.getFile():out.blob
      if(!engine.complete(planned.width,planned.height,planned.frames,out.width??planned.width,
          out.height??planned.height,out.frames,out.bytes,blob?.size))throw Error('Incomplete movie. Retry this export.')
      receipt={...planned,file:fileName,audio:out.audio,bytes:blob.size,checksum:await fingerprint(blob,{signal})}
      await review(engine,job)
      if(dir)await put('outputs',key,receipt)
      else await onDownload(blob,receipt,sidecars(job,receipt))
    }else{
      await review(engine,job)
      report('Verified '+receipt.file,1)
    }
    if(dir)for(const [path,data] of sidecars(job,receipt)){
      signal?.throwIfAborted()
      const prior=await existing(dir,path)
      const wanted=await fingerprint(data,{signal}),found=prior?await fingerprint(prior,{signal}):''
      if(engine.decide(...evidence,wanted,found)!==2)await write(dir,path,data)
    }
    receipts.push(receipt)
  }
  if(dir)await write(dir,'take-one-'+crypto.randomUUID().slice(0,10)+'.json',jsonBlob(receipts))
  return receipts
}
