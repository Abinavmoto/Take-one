// Local Kokoro TTS. Nothing here runs until speakScript() or loadVoice() is called.
// Pack files are pinned, size-checked and SHA-256 verified before use.
import {FPS} from './edit.js'

const kokoroJs={
  name:'kokoro-js',
  url:'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js',
  bytes:2135146,
  hash:'6067712fe4c43cdb36c762f860a5ab8d96ea1d9c8882466438eb9f3d0d20be8f'
}
const wasmMjs={
  name:'ONNX Runtime loader',
  url:'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.mjs',
  bytes:44484,
  hash:'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'
}
const wasmBin={
  name:'ONNX Runtime WASM',
  url:'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.wasm',
  bytes:21596019,
  hash:'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39'
}
const revision='1939ad2a8e416c0acfeecc08a694d14ef25f2231'
const modelBase='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/'+revision+'/'
const liveBase='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/'
const modelFiles=[
  {name:'config.json',path:'config.json',bytes:44,hash:'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f'},
  {name:'tokenizer.json',path:'tokenizer.json',bytes:3497,hash:'77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'},
  {name:'tokenizer_config.json',path:'tokenizer_config.json',bytes:113,hash:'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20'},
  {name:'Kokoro model',path:'onnx/model_quantized.onnx',bytes:92361116,hash:'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'}
]
export const ttsVoices=[
  {id:'af_heart',name:'Heart · American female',hash:'d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'},
  {id:'af_bella',name:'Bella · American female',hash:'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b'},
  {id:'af_nicole',name:'Nicole · American female',hash:'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a'},
  {id:'af_sarah',name:'Sarah · American female',hash:'4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a'},
  {id:'af_sky',name:'Sky · American female',hash:'4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9'},
  {id:'am_michael',name:'Michael · American male',hash:'1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'},
  {id:'am_adam',name:'Adam · American male',hash:'162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716'},
  {id:'am_fenrir',name:'Fenrir · American male',hash:'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43'},
  {id:'am_puck',name:'Puck · American male',hash:'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0'},
  {id:'bf_emma',name:'Emma · British female',hash:'669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'},
  {id:'bf_isabella',name:'Isabella · British female',hash:'3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f'},
  {id:'bm_george',name:'George · British male',hash:'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'},
  {id:'bm_lewis',name:'Lewis · British male',hash:'b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97'}
]
const voiceBytes=522240
const cacheName='take-one-tts-kokoro-v1'
const pauseSeconds=0.16
const maxPhraseChars=220

export const ttsPack={
  engine:'Kokoro-82M q8',
  revision,
  firstUseBytes:kokoroJs.bytes+wasmMjs.bytes+wasmBin.bytes+modelFiles.reduce((n,a)=>n+a.bytes,0)+voiceBytes,
  note:'First use downloads about 117 MB: the Kokoro runtime, ONNX Runtime WASM, the 8-bit model and one voice. Later voices add 0.52 MB each.'
}

function voiceAsset(id){
  const voice=ttsVoices.find(v=>v.id===id)
  if(!voice)throw Error('Choose a listed Kokoro voice.')
  return {name:voice.name+' voice',path:'voices/'+voice.id+'.bin',bytes:voiceBytes,hash:voice.hash,voice:voice.id}
}

async function cacheStore(){
  try{return await caches.open(cacheName)}catch{return null}
}
async function digest(data){
  const hash=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
async function valid(data,asset){
  return data.byteLength===asset.bytes&&await digest(data)===asset.hash
}
async function readCache(cache,url,asset){
  try{
    const hit=await cache?.match(url)
    if(!hit)return null
    const data=await hit.arrayBuffer()
    return await valid(data,asset)?data:null
  }catch{return null}
}
async function download(asset,url,signal,onProgress){
  signal?.throwIfAborted()
  let response
  try{
    response=await fetch(url,{credentials:'omit',signal,referrerPolicy:'no-referrer'})
    if(!response.ok||!response.body)throw Error()
  }catch(e){
    signal?.throwIfAborted()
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
      onProgress?.(size)
    }
  }finally{reader.cancel().catch(()=>{})}
  signal?.throwIfAborted()
  if(size!==asset.bytes||!(await valid(data,asset)))throw Error('The '+asset.name+' did not pass verification. Check for an updated studio.')
  return data.buffer
}
async function getAsset(asset,url,cache,signal,onProgress){
  const cached=await readCache(cache,url,asset)
  if(cached)return {data:cached,cached:true}
  const data=await download(asset,url,signal,onProgress)
  if(cache)try{await cache.put(url,new Response(data))}catch{}
  return {data,cached:false}
}
async function seedLibraryCache(name,url,data){
  try{
    const cache=await caches.open(name)
    await cache.put(url,new Response(data))
  }catch{}
}

export async function ttsCached(voice='af_heart'){
  try{
    const cache=await cacheStore()
    if(!cache)return false
    const needed=[kokoroJs,wasmMjs,wasmBin,...modelFiles.map(a=>({...a,url:modelBase+a.path}))]
    const selected=voiceAsset(voice)
    needed.push({...selected,url:modelBase+selected.path})
    for(const asset of needed){
      const url=asset.url||asset.url
      if(!await readCache(cache,asset.url||url,asset))return false
    }
    return true
  }catch{return false}
}

export function splitPhrases(script){
  const text=String(script||'').replace(/\r/g,'').trim()
  if(!text)return []
  const sentences=text.split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean)
  const phrases=[]
  for(const sentence of sentences){
    if(sentence.length<=maxPhraseChars){phrases.push(sentence);continue}
    let rest=sentence
    while(rest.length>maxPhraseChars){
      let cut=Math.max(rest.lastIndexOf(', ',maxPhraseChars),rest.lastIndexOf('; ',maxPhraseChars),rest.lastIndexOf(' ',maxPhraseChars))
      if(cut<40)cut=maxPhraseChars
      phrases.push(rest.slice(0,cut).trim())
      rest=rest.slice(cut).trim()
    }
    if(rest)phrases.push(rest)
  }
  return phrases
}

export function encodeWav(samples,sampleRate){
  const pcm=samples instanceof Float32Array?samples:Float32Array.from(samples)
  const bytes=new ArrayBuffer(44+pcm.length*2)
  const view=new DataView(bytes)
  const write=(at,text)=>{for(let i=0;i<text.length;i++)view.setUint8(at+i,text.charCodeAt(i))}
  write(0,'RIFF');view.setUint32(4,36+pcm.length*2,true);write(8,'WAVE')
  write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true)
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true)
  write(36,'data');view.setUint32(40,pcm.length*2,true)
  let o=44
  for(let i=0;i<pcm.length;i++,o+=2){
    const s=Math.max(-1,Math.min(1,pcm[i]))
    view.setInt16(o,s<0?s*0x8000:s*0x7fff,true)
  }
  return new Blob([bytes],{type:'audio/wav'})
}

let session=null
async function loadRuntime(signal,progress){
  if(session?.tts)return session
  const cache=await cacheStore()
  const files=[
    kokoroJs,wasmMjs,wasmBin,
    ...modelFiles.map(a=>({...a,url:modelBase+a.path,live:liveBase+a.path}))
  ]
  const total=files.reduce((n,a)=>n+a.bytes,0)
  let loaded=0,last=-1
  const parts=[]
  for(const asset of files){
    const url=asset.url||asset.url
    const part=await getAsset(asset,asset.url||url,cache,signal,bytes=>{
      const pct=Math.floor(100*(loaded+bytes)/total)
      if(pct===last)return
      last=pct
      progress?.('Downloading Kokoro voice pack · '+pct+'%',.05+.55*pct/100)
    })
    parts.push(part)
    loaded+=asset.bytes
    if(asset.live)await seedLibraryCache('transformers-cache',asset.live,part.data)
  }
  progress?.('Starting local speech synthesis…',.62)
  const jsUrl=URL.createObjectURL(new Blob([parts[0].data],{type:'text/javascript'}))
  const mjsUrl=URL.createObjectURL(new Blob([parts[1].data],{type:'text/javascript'}))
  const wasmUrl=URL.createObjectURL(new Blob([parts[2].data],{type:'application/wasm'}))
  try{
    const module=await import(jsUrl)
    module.env.wasmPaths={mjs:mjsUrl,wasm:wasmUrl}
    const tts=await module.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{
      dtype:'q8',device:'wasm',
      progress_callback:info=>{
        if(info?.status==='progress'&&info.total)progress?.('Loading Kokoro model…',.62+.12*(info.loaded/info.total))
      }
    })
    session={tts,cached:await ttsCached(),urls:[jsUrl,mjsUrl,wasmUrl]}
    return session
  }catch(error){
    URL.revokeObjectURL(jsUrl);URL.revokeObjectURL(mjsUrl);URL.revokeObjectURL(wasmUrl)
    throw error
  }
}

async function loadVoice(id,signal){
  const asset=voiceAsset(id)
  const cache=await cacheStore()
  const part=await getAsset({...asset,url:modelBase+asset.path},modelBase+asset.path,cache,signal)
  await seedLibraryCache('kokoro-voices',liveBase+asset.path,part.data)
  return part
}

export async function speakScript(script,{voice='af_heart',speed=1,signal=new AbortController().signal,progress=()=>{}}={}){
  signal.throwIfAborted()
  const phrases=splitPhrases(script)
  if(!phrases.length)throw Error('Paste or import a script first.')
  if(phrases.join(' ').length>8000)throw Error('Use a script under 8,000 characters.')
  const started=performance.now()
  const runtime=await loadRuntime(signal,progress)
  await loadVoice(voice,signal)
  const sampleRate=24000
  const chunks=[]
  const timed=[]
  let samples=0
  for(let i=0;i<phrases.length;i++){
    signal.throwIfAborted()
    progress('Speaking phrase '+(i+1)+' of '+phrases.length+'…',.75+.23*i/phrases.length)
    const audio=await runtime.tts.generate(phrases[i],{voice,speed})
    const pcm=audio.audio instanceof Float32Array?audio.audio:Float32Array.from(audio.audio)
    const start=samples/sampleRate
    chunks.push(pcm)
    samples+=pcm.length
    timed.push({text:phrases[i],start,end:samples/sampleRate,startFrame:Math.round(start*FPS),endFrame:Math.round(samples/sampleRate*FPS)})
    if(i<phrases.length-1){
      const gap=new Float32Array(Math.round(sampleRate*pauseSeconds))
      chunks.push(gap)
      samples+=gap.length
    }
  }
  const pcm=new Float32Array(samples)
  let at=0
  for(const chunk of chunks){pcm.set(chunk,at);at+=chunk.length}
  const wav=encodeWav(pcm,sampleRate)
  progress('Voice-over ready.',1)
  return {
    wav,pcm,sampleRate,voice,phrases:timed,
    duration:samples/sampleRate,
    frames:Math.max(1,Math.round(samples/sampleRate*FPS)),
    cached:await ttsCached(voice),
    loadAndSpeakMs:Math.round(performance.now()-started)
  }
}
