import {FPS} from './edit.js'
import {tamilAssets,createTamilEngine,tamilWindow} from './tamil.js'

// English speech pack. Only pinned reader code runs in a dedicated Worker.
// Media is passed to it locally via transferable ArrayBuffers.
const assets=[
  {name:'speech engine',url:'https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js',
    bytes:5804767,hash:'29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c'},
  {name:'English model',archive:true,url:'https://fiddle-app.github.io/voice-models/vosk-model-small-en-us-0.15.tar.gz',
    bytes:41206679,hash:'3bbf14cdab784964e2a6bf7347627b09ee747ab757c15a004ece788814309ad3'}
]
const bloodURL=new URL('./blood-transcribe.wasm?v=3',import.meta.url).href
const cacheName='take-one-speech-en-us-015-v1'
function pack(language){
  if(language==='en')return assets
  if(language==='ta')return tamilAssets
  throw Error('Choose English or Tamil for transcription.')
}

export function speechPackVersion(language){
  return [new URL(bloodURL).search,...pack(language).map(asset=>asset.hash)].join('/')
}

async function cacheStore(){
  try{return await caches.open(cacheName)}catch{return null}
}
export async function modelCached(language='en'){
  try{
    const cache=await cacheStore()
    if(!cache)return false
    const keys=await cache.keys()
    return [...pack(language).map(a=>a.url),bloodURL].every(url=>keys.some(k=>k.url===new URL(url,location.href).href))
  }catch{return false}
}
async function valid(data,asset){
  if(data.byteLength!==asset.bytes)return false
  const digest=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')===asset.hash
}
async function saveAsset(asset,cache,data,file){
  // Retain the archive as a Blob, including a file-backed Blob when
  // available, so it can be handed straight to the speech worker.
  const payload=asset.archive?(file||new Blob([data],{type:'application/gzip'})):data
  let cached=false
  if(cache)try{await cache.put(asset.url,new Response(payload));cached=true}catch{}
  return {data:payload,cached}
}
async function getAsset(asset,cache,signal,onProgress,files){
  if(files.length){
    const entry=files.find(f=>f.size===asset.bytes)
    if(!entry)throw Error('Missing '+asset.name+' in the local speech pack.')
    const data=await entry.arrayBuffer()
    if(!await valid(data,asset))throw Error('Your '+asset.name+' did not pass verification. Use the exact speech pack.')
    signal.throwIfAborted()
    return saveAsset(asset,cache,data,entry)
  }
  signal.throwIfAborted()
  let local
  try{local=await cache?.match(asset.url)}catch{}
  if(local){
    const blob=await local.blob()
    if(blob.size===asset.bytes){
      const data=await blob.arrayBuffer()
      if(await valid(data,asset))return {data:asset.archive?blob:data,cached:true}
    }
  }
  let response
  try{
    response=await fetch(asset.url,{credentials:'omit',signal,referrerPolicy:'no-referrer'})
    if(!response.ok||!response.body)throw Error()
  }catch(e){
    signal.throwIfAborted()
    throw Error('Cannot download the '+asset.name+'. Check your connection and try again.')
  }
  const reader=response.body.getReader()
  const data=new Uint8Array(asset.bytes)
  let size=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(value.byteLength>data.length-size)throw Error('Unexpected '+asset.name+' size.')
      data.set(value,size)
      size+=value.byteLength
      onProgress(size)
    }
  }finally{reader.cancel().catch(()=>{})}
  signal.throwIfAborted()
  if(size!==asset.bytes||!(await valid(data,asset)))throw Error('The '+asset.name+' did not pass verification. Check for an updated studio.')
  return saveAsset(asset,cache,data.buffer)
}

function createEngine(bundle){
  // vosk-browser 0.0.8 embeds its standalone recognizer as a base64 worker.
  // Run it without the library's page wrapper or second IDB filesystem.
  // The latter would persist another unpacked copy under each Blob URL.
  // Adaptations to this Apache-2.0 worker are documented in web/transcription.
  const source=new TextDecoder().decode(bundle)
  const prefix="var WorkerFactory = createBase64WorkerFactory('"
  const start=source.indexOf(prefix)+prefix.length,stop=source.indexOf("'",start)
  if(start<prefix.length||stop<start)throw Error('Unexpected speech worker package.')
  const code=atob(source.slice(start,stop))
    .replace('this.logger.debug(JSON.stringify(message));','')
    .replace('this.Vosk.FS.mount(this.Vosk.IDBFS, {}, storagePath);','')
    .replace('return this.Vosk.syncFilesystem(true);','return true;')
    .replace('return this.Vosk.syncFilesystem(false);','return true;')
  const url=URL.createObjectURL(new Blob([code],{type:'application/javascript'}))
  try{return new Worker(url,{name:'Take One · speech'})}
  finally{URL.revokeObjectURL(url)}
}

function ask(worker,signal,message){
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const finish=(error,data)=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      worker.onmessage=worker.onerror=null
      if(error)reject(error)
      else resolve(data)
    }
    const abort=()=>finish(signal.reason)
    const timer=setTimeout(()=>finish(Error('Speech recognition timed out. Try a shorter clip.')),120000)
    signal.addEventListener('abort',abort,{once:true})
    worker.onerror=()=>finish(Error('The speech worker stopped. Check browser memory or reload the editor.'))
    worker.onmessage=({data})=>{
      if(data?.event==='error')return finish(Error(data.error||'Cannot process the audio.'))
      finish(null,data)
    }
    try{worker.postMessage(message,message.data?[message.data.buffer]:[])}
    catch(e){finish(e)}
  })
}

const block=16000
async function processor(signal,cache){
  let file
  try{file=await cache?.match(bloodURL)}catch{}
  if(!file){
    file=await fetch(bloodURL,{signal})
    if(!file.ok)throw Error('Could not load Blood audio processing.')
    if(cache)try{await cache.put(bloodURL,file.clone())}catch{}
  }
  const {instance,module:compiled}=await WebAssembly.instantiate(await file.arrayBuffer(),{})
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const input=e.blood_alloc((block*3+30)*4,16),output=e.blood_alloc(block*8,16)
  if(!input||!output)throw Error('No space for caption processing.')
  return {
    compiled,
    samples(src,start,n,scale=true){
      const pcm=new Float32Array(e.memory.buffer,input,n*3+30)
      const i=start*3-15
      pcm.fill(0)
      pcm.set(src.subarray(Math.max(0,i),i+pcm.length),Math.max(0,-i))
      if(e.transcript_convert(input,pcm.length,output,n)!==n)throw Error('Cannot resample this audio.')
      const data=new Float32Array(e.memory.buffer,output,n).slice()
      if(scale)for(let j=0;j<n;j++)data[j]*=32768
      return data
    },
    fillers(words,language){
      const n=words.length
      if(!n)return []
      if(n>block)throw Error('Too many words. Use a shorter window.')
      const triples=new Uint32Array(e.memory.buffer,input,n*3)
      const cuts=new Uint32Array(e.memory.buffer,output,n*2)
      cuts.fill(0)
      words.forEach(({start,end,text,score=1},i)=>{
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>0xffffffff)
          throw Error('Invalid word timing.')
        const token=text.normalize('NFC').toLowerCase().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu,'')
        const match=/^(?:u+h+|u+m+|e+rm+|h+m+)$/.test(token)||
          (language==='ta'&&/^(?:அம்|ம்ம்|ஹ்ம்|உம்|எம்)$/.test(token))
        triples.set([start,end,Number(match&&score>=.5)],i*3)
      })
      if(!e.transcript_fillers(input,n*3,output,n*2))return []
      return words.flatMap((w,i)=>cuts[2*i+1]?[{...w,start:cuts[2*i],end:cuts[2*i+1]}]:[])
    },
    groups(words,width){
      const n=words.length
      if(!n)return []
      if(n>block)throw Error('Too many words. Split this recording into shorter clips first.')
      const triples=new Uint32Array(e.memory.buffer,input,n*3)
      words.forEach((w,i)=>triples.set([w.from,w.to,w.text.length],i*3))
      if(e.transcript_group(input,n*3,output,n,width)!==n)throw Error('Invalid word timings.')
      const splits=new Uint8Array(e.memory.buffer,output,n),groups=[]
      let at=0
      for(let i=0;i<n;i++)if(splits[i]){
        groups.push(words.slice(at,i+1))
        at=i+1
      }
      return groups
    }
  }
}

function strongerChannel(buffer,from,to){
  let level=-1,source
  for(let i=0;i<Math.min(2,buffer.numberOfChannels);i++){
    const data=buffer.getChannelData(i).subarray(from,to)
    let power=0
    for(let k=0;k<data.length;k+=8)power+=data[k]*data[k]
    if(power>level){level=power;source=data}
  }
  return source
}
function timed(groups,c){
  return groups.map((words,i)=>{
    const from=Math.max(0,words[0].from-1)
    const next=i+1<groups.length?Math.max(from+1,groups[i+1][0].from-1):c.len
    const to=Math.min(c.len,next,Math.max(from+16,words.at(-1).to+3))
    return {start:c.start+from,len:to-from,source:c,
      text:words.map(w=>w.text).join(' '),uncertain:words.some(w=>w.score<.7)}
  }).filter(c=>c.len>0)
}

export async function fillerRanges(words,{language='en',signal=new AbortController().signal}={}){
  signal.throwIfAborted()
  const prep=await processor(signal,await cacheStore())
  signal.throwIfAborted()
  return prep.fillers(words,language)
}

function checkSources(sources){
  if(!sources.length)throw Error('Choose a recording with speech.')
  if(sources.some(s=>s.buffer?.sampleRate!==48000))throw Error('Use a 48 kHz project. Reimport or reload the clip.')
}

// The editor uses a one-shot session. Indexing a long interview reuses the
// loaded model but finalizes a fresh recognizer for every padded interval.
export async function openSpeechSession({files=[],language='en',signal=new AbortController().signal,progress=()=>{}}={}){
  signal.throwIfAborted()
  const bundle=pack(language),ta=language==='ta',label=ta?'Tamil':'English'
  if(files.length&&files.length!==bundle.length)throw Error('Select all '+bundle.length+' files from the '+label+' pack.')
  const packBytes=bundle.reduce((n,a)=>n+a.bytes,0)
  const cache=await cacheStore()
  const prep=await processor(signal,cache),parts=[]
  let loaded=0,lastPct=-1
  for(const asset of bundle){
    parts.push(await getAsset(asset,cache,signal,bytes=>{
      const pct=Math.floor(100*(loaded+bytes)/packBytes)
      if(pct===lastPct)return
      lastPct=pct
      progress('Downloading '+label+' speech pack · '+pct+'%',.35*pct/100)
    },files))
    loaded+=asset.bytes
  }
  signal.throwIfAborted()
  progress('Starting '+label+' speech recognition…',.36)
  const worker=ta?createTamilEngine(parts[0].data):createEngine(parts[0].data)
  const modelUrl=ta?null:URL.createObjectURL(parts[1].data)
  let busy=false,closed=false
  function close(){
    if(closed)return
    closed=true
    signal.removeEventListener('abort',close)
    worker.terminate()
  }
  try{
    if(ta){
      await ask(worker,signal,{action:'load',data:new Uint8Array(parts[4].data),
        compiled:prep.compiled,mjs:parts[1].data,wasm:parts[2].data,vocab:parts[3].data})
    }else{
      worker.postMessage({action:'set',key:'logLevel',value:-1})
      const loaded=await ask(worker,signal,{action:'load',modelUrl})
      if(loaded?.event!=='load'||loaded.result!==true)throw Error('Cannot open the English speech model.')
    }
    parts.forEach(p=>{p.data=null})
    const cached=parts.every(p=>p.cached)&&await modelCached(language)
    signal.throwIfAborted()
    signal.addEventListener('abort',close,{once:true})
    return {run,close,cached}
  }catch(error){
    close()
    throw error
  }finally{
    if(modelUrl)URL.revokeObjectURL(modelUrl)
  }

  async function run(sources,{width=42,progress=()=>{}}={}){
    signal.throwIfAborted()
    if(closed||busy)throw Error('This speech session is closed or already in use.')
    checkSources(sources)
    busy=true
    try{return await process(sources,width,progress)}
    catch(error){
      // A failed or timed out worker may still post a late reply.
      close()
      throw error
    }finally{busy=false}
  }
  async function process(sources,width,progress){
    const cues=[],timeline=[],fillers=[]
    const total=sources.reduce((a,s)=>a+s.clip.len/FPS,0)
    let elapsed=0
    for(const {clip,buffer,channel} of sources){
      signal.throwIfAborted()
      const recognizerId=clip.id,sampleRate=16000
      const from=Math.round(clip.off*48000/FPS),to=Math.round((clip.off+clip.len)*48000/FPS)
      const src=channel==null?strongerChannel(buffer,from,to):buffer.getChannelData(channel).subarray(from,to)
      const size=Math.floor(src.length/3)
      if(!size)continue
      const words=[]
      if(ta){
        // Limit the attention matrix and worker allocation on long recordings.
        for(let i=0;i<size;){
          const count=tamilWindow(src,i,size-i),data=new Float32Array(count)
          for(let j=0;j<count;j+=block)data.set(prep.samples(src,i+j,Math.min(block,count-j),false),j)
          const pct=Math.floor(100*(elapsed+i/sampleRate)/total)
          progress('Recognizing Tamil · '+pct+'%',pct/100)
          if(!data.some(x=>Math.abs(x)>.0001)){i+=count;continue}
          const result=await ask(worker,signal,{action:'recognize',data})
          const frame=t=>Math.round((i+t*count/result.rows)*FPS/sampleRate)
          for(const w of result.words){
            const from=Math.max(frame(w.from),words.at(-1)?.to||0)
            const to=Math.min(clip.len,Math.max(from+1,frame(w.to)))
            if(from<to)words.push({text:w.text,score:w.score,from,to})
          }
          i+=count
        }
      }else{
        await ask(worker,signal,{action:'create',recognizerId,sampleRate})
        worker.postMessage({action:'set',recognizerId,key:'words',value:true})
        function receive(message){
          if(message.event!=='result')return
          for(const w of message.result?.result||[]){
            if(!Number.isFinite(w.start)||!Number.isFinite(w.end)||!w.word?.trim())continue
            const from=Math.max(0,Math.round(w.start*FPS),words.at(-1)?.to||0)
            const to=Math.min(clip.len,Math.max(from+1,Math.round(w.end*FPS)))
            if(from>=to)continue
            words.push({text:w.word.trim(),from,to,score:w.conf})
          }
        }
        for(let i=0;i<size;i+=block){
          const data=prep.samples(src,i,Math.min(block,size-i))
          const pct=Math.floor(100*(elapsed+i/sampleRate)/total)
          progress('Recognizing speech · '+pct+'%',pct/100)
          receive(await ask(worker,signal,{action:'audioChunk',recognizerId,sampleRate,data}))
        }
        receive(await ask(worker,signal,{action:'retrieveFinalResult',recognizerId}))
        await ask(worker,signal,{action:'remove',recognizerId})
      }
      const aligned=words.map(w=>({start:clip.start+w.from,end:clip.start+w.to,text:w.text,score:w.score}))
      timeline.push(...aligned)
      fillers.push(...prep.fillers(aligned,language))
      cues.push(...timed(prep.groups(words,width),clip))
      elapsed+=clip.len/FPS
    }
    progress('Building captions…',1)
    return {cues,words:timeline,fillers}
  }
}

export async function recognize(sources,options={}){
  options.signal?.throwIfAborted()
  checkSources(sources)
  const session=await openSpeechSession(options)
  try{
    const result=await session.run(sources,{width:options.width,
      progress:(message,fraction)=>options.progress?.(message,.4+.6*fraction)})
    return {...result,cached:session.cached}
  }finally{session.close()}
}
