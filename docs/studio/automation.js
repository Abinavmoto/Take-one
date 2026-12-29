// Agent-facing studio API. Every edit goes through the same workbench
// helpers as the UI so undo, selection and autosave stay consistent.
import {project,make,modelDefaults,animatable,clip,track,all,fit,insert,keyframe,evaluated,clamp,FPS,end,active,lane,uid} from './edit.js'
import {media,modelParams} from './media.js'
import {locatePart,modelParts} from './model.js'
import {render} from './render.js'

export const VERSION='1.1.0'
const MODES=new Set(['balanced','blood','compact','native','native-compressed'])
const AUDIO=new Set(['aac','alac'])
const SIZES=new Set([360,720,1080])
const PROPS=new Set(['name','text','start','len','duration','off','x','y','scale','opacity','fade','volume',
  'orbit','tilt','zoom','explode','rotation','speed','color','size','highlight','brightness','contrast','saturation','fit'])

function fail(message){throw Error(message)}
function frames(time,label='time'){
  if(time==null)return null
  if(typeof time==='object'&&Number.isInteger(time.frame))return time.frame
  const n=typeof time==='object'?time.time??time.at:time
  if(!Number.isFinite(n))fail('Give '+label+' in seconds.')
  return Math.round(n*FPS)
}
function json(value){return JSON.parse(JSON.stringify(value))}
function filenameOf(url,fallback){
  try{
    const path=new URL(url,location.href).pathname
    const base=decodeURIComponent(path.split('/').filter(Boolean).pop()||'')
    return base||fallback
  }catch{return fallback}
}
async function asFile(input,options={}){
  if(input==null)fail('Pass a URL, Blob, File, or ArrayBuffer with a filename.')
  if(typeof input==='string'){
    const response=await fetch(input)
    if(!response.ok)fail('Could not download '+input+' ('+response.status+').')
    const blob=await response.blob()
    const name=options.name||filenameOf(input,'download')
    return new File([blob],name,{type:blob.type||options.type||''})
  }
  if(typeof input==='object'&&(input.url||input.blob||input.file||input.data||input.buffer)){
    if(input.url)return asFile(input.url,{name:input.name||options.name,type:input.type||options.type})
    if(input.file)return asFile(input.file,{name:input.name||options.name})
    if(input.blob)return asFile(input.blob,{name:input.name||options.name,type:input.type||options.type})
    return asFile(input.data??input.buffer,{name:input.name||options.name,type:input.type||options.type})
  }
  if(input instanceof File){
    if(options.name&&options.name!==input.name)return new File([input],options.name,{type:input.type})
    return input
  }
  if(input instanceof Blob){
    const name=options.name||input.name
    if(!name)fail('Give a filename when importing a Blob or ArrayBuffer.')
    return new File([input],name,{type:input.type||options.type||''})
  }
  if(input instanceof ArrayBuffer||ArrayBuffer.isView(input)){
    const name=options.name
    if(!name)fail('Give a filename when importing an ArrayBuffer.')
    return new File([input],name,{type:options.type||''})
  }
  fail('Pass a URL, Blob, File, or ArrayBuffer with a filename.')
}
function readProject(input){
  let raw=input
  if(typeof raw==='string'){
    try{raw=JSON.parse(raw)}catch{fail('Project JSON is not valid JSON.')}
  }
  if(!raw||typeof raw!=='object')fail('Project JSON must be an object.')
  if(raw.project&&!Array.isArray(raw.tracks))raw=raw.project
  const next=structuredClone(raw)
  if(next.version!==1)fail('This studio reads project version 1.')
  if(!Array.isArray(next.tracks)||!next.tracks.length)fail('Project JSON needs a tracks array.')
  next.name=String(next.name||'Untitled edit').slice(0,65)
  next.tall=!!next.tall
  for(const t of next.tracks){
    if(!t||typeof t!=='object')fail('Each track must be an object.')
    if(!['text','picture','audio'].includes(t.type))fail('Track type must be text, picture or audio.')
    t.id=t.id||uid()
    t.name=String(t.name||t.type)
    t.muted=!!t.muted
    t.hidden=!!t.hidden
    if(!Array.isArray(t.clips))t.clips=[]
    for(const c of t.clips){
      if(!c||typeof c!=='object'||!c.kind)fail('Each clip needs a kind.')
      c.id=c.id||uid()
      c.keys=Array.isArray(c.keys)?c.keys:[]
    }
  }
  return next
}
function findTrack(p,spec,kind){
  const type=kind==='audio'?'audio':kind==='text'?'text':'picture'
  if(spec==null||spec==='')return null
  const t=typeof spec==='number'?p.tracks[spec]:p.tracks.find(t=>t.id===spec||t.name===spec)
  if(t){
    if(t.type!==type)fail('Track '+t.name+' cannot hold a '+kind+' clip.')
    return t
  }
  if(typeof spec==='string')return {create:spec,type}
  fail('No track named '+spec+'.')
}
function clipProps(input={}){
  const patch={}
  for(const [key,value] of Object.entries(input)){
    if(!PROPS.has(key))continue
    patch[key==='text'?'name':key]=value
  }
  if(input.duration!=null&&input.len==null)patch.len=Math.max(1,Math.round(Number(input.duration)*FPS))
  if(input.time!=null&&input.start==null)patch.start=frames(input.time,'start')
  delete patch.duration
  delete patch.time
  delete patch.text
  return patch
}

export function installAutomation(){
  let host,settle,failReady
  const ready=new Promise((resolve,reject)=>{settle=resolve;failReady=reject})
  let chain=Promise.resolve()
  const serial=fn=>{
    const run=chain.then(fn,fn)
    chain=run.then(()=>{},()=>{})
    return run
  }
  const withHost=fn=>serial(async()=>{
    await ready
    if(!host)fail('The studio is not ready.')
    if(host.blocked)fail('Open a copy to recover this edit.')
    return fn(host)
  })

  const api={
    version:VERSION,
    ready,
    getProject(){
      return withHost(async h=>json(h.project))
    },
    loadProject(input){
      return withHost(async h=>{
        if(h.modalOpen())fail('Close the open dialog before loading a project.')
        const next=readProject(input)
        h.activate(next)
        return json(h.project)
      })
    },
    blankProject(){
      return withHost(async()=>json(project(false)))
    },
    importFile(input,options={}){
      return withHost(async h=>{
        const file=await asFile(input,options)
        return h.importOne(file)
      })
    },
    importUrl(url,options={}){
      return withHost(async h=>{
        if(h.modalOpen())fail('Close the open dialog before importing.')
        const imported=await h.importFromUrl(url,options)
        if(options.captions!==false&&imported.captions?.length&&options.applyCaptions!==false)
          h.applySrt(imported.captions[0].srt)
        if(options.transcribe)h.transcribe()
        return imported
      })
    },
    addClip(options={}){
      return withHost(async h=>{
        if(h.modalOpen())fail('Close the open dialog before adding a clip.')
        const p=h.project
        const start=frames(options.time??options.start??h.frame/FPS,'start')??h.frame
        if(start<0||start>=108000)fail('Clip start is outside the one-hour timeline.')
        let created
        h.commit(()=>{
          let c
          if(options.mediaId){
            const a=media.get(options.mediaId)
            if(!a)fail('No imported media with id '+options.mediaId+'.')
            const len=options.duration!=null?Math.max(1,Math.round(options.duration*FPS)):
              options.len??Math.min(a.len,108000-start)
            const extra=a.kind==='model'?{...modelDefaults,src:a.id}:
              a.kind==='image'?{src:a.id}:{src:a.id,max:a.len}
            c=make(a.kind,options.name||a.name,start,len,{...extra,...clipProps(options.props||options)})
            c.src=a.id
            if(a.kind!=='image'&&a.kind!=='model')c.max=a.len
          }else if((options.kind||'text')==='text'){
            const len=options.duration!=null?Math.max(1,Math.round(options.duration*FPS)):options.len??90
            c=make('text',options.text||options.name||'Caption',start,len,{size:52,y:35,highlight:'',color:'#ff594d',...clipProps(options.props||{})})
          }else fail('Give mediaId, or kind "text" to add a caption.')
          Object.assign(c,clipProps(options))
          c.start=start
          const spec=findTrack(p,options.track,c.kind)
          if(!spec)h.put(c,options.trackName)
          else{
            const t=spec.create?(()=>{
              const laneNew=lane(spec.create,spec.type)
              const i=spec.type==='picture'?p.tracks.findIndex(l=>l.type!=='text'):spec.type==='audio'?p.tracks.length:0
              p.tracks.splice(i===-1?p.tracks.length:i,0,laneNew)
              return laneNew
            })():spec
            if(!fit(t,c))fail('That clip overlaps another clip or exceeds the source length.')
            insert(p,c,t.id)
            h.select(c.id)
          }
          created=c
        })
        return {clipId:created.id,mediaId:created.src||null,kind:created.kind,track:track(h.project,created.id)?.name,start:created.start,len:created.len}
      })
    },
    updateClip(id,patch={}){
      return withHost(async h=>{
        const c=clip(h.project,id)
        if(!c)fail('No clip with id '+id+'.')
        const next=clipProps(patch)
        if(!Object.keys(next).length)fail('Give at least one clip property to update.')
        h.commit(()=>{
          const live=clip(h.project,id)
          const laneNow=track(h.project,id)
          if(next.start!=null||next.len!=null){
            const trial={...live,start:next.start??live.start,len:next.len??live.len}
            if(!fit(laneNow,trial))fail('Length or start overlaps another clip or exceeds the source.')
          }
          for(const [key,value] of Object.entries(next)){
            if(key==='duration'||key==='time'||key==='text')continue
            if(animatable.includes(key)&&live.keys.length)keyframe(live,h.frame,{[key]:value})
            else live[key]=value
          }
        })
        return json(clip(h.project,id))
      })
    },
    setKeyframes(id,keys,options={}){
      return withHost(async h=>{
        const c=clip(h.project,id)
        if(!c)fail('No clip with id '+id+'.')
        if(c.kind==='audio')fail('Audio clips do not take animation keyframes.')
        if(!Array.isArray(keys)||!keys.length)fail('Give one or more keyframes.')
        h.commit(()=>{
          const live=clip(h.project,id)
          if(options.replace)live.keys=[]
          for(const key of keys){
            const frame=frames(key.time??key.at??key.frame,'keyframe')
            if(frame==null)fail('Each keyframe needs a time in seconds.')
            if(frame<live.start||frame>=end(live))fail('Keyframe time is outside the clip.')
            const patch={}
            for(const prop of animatable)if(key[prop]!==undefined)patch[prop]=key[prop]
            if(key.x===undefined&&key.X!==undefined)patch.x=key.X
            if(key.y===undefined&&key.Y!==undefined)patch.y=key.Y
            keyframe(live,clamp(frame,live.start,end(live)-1),patch)
          }
        })
        return json(clip(h.project,id).keys)
      })
    },
    addCallout(modelClipId,options={}){
      return withHost(async h=>{
        const c=clip(h.project,modelClipId)
        if(!c||c.kind!=='model')fail('Select a 3D clip to add a part callout.')
        const part=options.part
        if(!part)fail('Give the part name from mesh.parts.')
        const frame=frames(options.time??h.frame/FPS,'callout')??h.frame
        if(!active(c,frame))fail('Move the playhead over this 3D clip first.')
        const names=modelParts(modelParams(c))
        if(!names.includes(part))fail('This model has no part named '+part+'.')
        h.seek(frame)
        const q=evaluated(c,frame),screen=document.getElementById('screen')
        const w=screen.width,hgt=screen.height
        const point=Array.isArray(options.point)?options.point:null
        const at=locatePart(w,hgt, (c.off+frame-c.start)/FPS, modelParams(q), part, point)
        const x=at?.5+q.x/100+(at.x/w-.5)*q.scale:.5
        const y=at?.5+q.y/100+(at.y/hgt-.5)*q.scale:.5
        const len=options.duration!=null?Math.max(1,Math.round(options.duration*FPS)):4*FPS
        const label=(options.text||options.label||part).toString().slice(0,80)
        const callout=make('text',label,frame,len,{color:options.color||'#ff4359',size:options.size||38,
          motion:{kind:'arrow',span:len,part, ...point&&{at:point}, targetX:x,targetY:y,
            labelX:options.labelX??(x>.5?.14:-.14), labelY:options.labelY??(y>.42?-.13:.13),
            occlude:options.occlude!==false, place:options.place||'auto'}})
        h.commit(()=>h.put(callout,'Motion'))
        h.select(c.id)
        return {clipId:callout.id,part,text:callout.name,start:callout.start,len:callout.len,track:'Motion'}
      })
    },
    export(settings={}){
      return withHost(async h=>{
        if(!all(h.project).length)fail('Add a clip before exporting.')
        h.pause()
        const short=settings.short??settings.resolution??1080
        if(!SIZES.has(short))fail('Resolution must be 360, 720 or 1080.')
        const mode=settings.mode||settings.encoder||'compact'
        if(!MODES.has(mode))fail('Encoder must be balanced, blood, compact, native or native-compressed.')
        const audio=settings.audio||'aac'
        if(!AUDIO.has(audio))fail('Audio must be aac or alac.')
        const progress=[]
        const onProgress=typeof settings.onProgress==='function'?settings.onProgress:null
        let result
        try{
          result=await render(h.project,{
            short,mode,audio,signal:settings.signal,
            progress:m=>{
              progress.push({processed:m.processed,frames:m.frames,size:m.size,elapsed:m.elapsed})
              onProgress?.(progress.at(-1))
            }
          })
        }catch(error){
          fail(error?.message||'Export failed.')
        }
        if(!result?.blob)fail('The export finished without a movie. Try Compact or a shorter timeline.')
        const blob=result.blob
        const arrayBuffer=await blob.arrayBuffer()
        if(settings.download)h.download(blob,'.mp4')
        return {
          blob,arrayBuffer,bytes:result.bytes,frames:result.frames,width:result.width,height:result.height,
          audio:result.audio,elapsed:result.elapsed,duration:result.frames/FPS,progress,backend:result.backend,nativeGroups:result.nativeGroups,nativeTransport:result.nativeTransport
        }
      })
    },
    parts(modelClipId){
      return withHost(async h=>{
        const c=clip(h.project,modelClipId)
        if(!c||c.kind!=='model')fail('Select a 3D clip to list parts.')
        return modelParts(modelParams(c))
      })
    },
    speakScript(script,options={}){
      return withHost(async h=>{
        if(h.modalOpen())fail('Close the open dialog before generating a voice-over.')
        const {speakScript,captionClipsFromSpeech,captionLane}=await import('./speech.js')
        const spoken=await speakScript(script,options)
        const voice=options.voice||spoken.voice||'af_heart'
        const imported=await h.importOne(new File([spoken.wav],'Voice-over · '+voice+'.wav',{type:'audio/wav'}))
        const audio=clip(h.project,imported.clipId)
        let captionIds=[]
        if(options.captions!==false){
          h.commit(()=>{
            const clips=captionClipsFromSpeech(spoken,{start:audio.start})
            h.project.tracks.unshift(captionLane(clips))
            captionIds=clips.map(c=>c.id)
          })
        }
        return {...imported,duration:spoken.duration,voice,phrases:spoken.phrases,captionIds,cached:spoken.cached}
      })
    },
    transcribe(clipId,options={}){
      return withHost(async h=>{
        const c=clip(h.project,clipId)
        if(!c)fail('No clip with id '+clipId+'.')
        const {transcribeClips,captionClipsFromCues,captionLane}=await import('./speech.js')
        const result=await transcribeClips(h.project,c,options)
        let captionIds=[]
        if(options.apply!==false&&result.cues.length){
          h.commit(()=>{
            const clips=captionClipsFromCues(result.cues)
            h.project.tracks.unshift(captionLane(clips,'Transcript'))
            captionIds=clips.map(item=>item.id)
          })
        }
        return {cues:json(result.cues),words:json(result.words),captionIds,cached:result.cached}
      })
    }
  }

  Object.defineProperty(window,'takeone',{value:api,writable:false,configurable:true})
  return {
    bind(next){host=next;settle(api)},
    fail(error){failReady(error instanceof Error?error:Error(String(error?.message||error||'Studio failed to start.')))}
  }
}
