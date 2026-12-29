import {changeView} from './interview-store.js'
import {videoPool} from './fast-video.js'
import {benchmarkScene} from './lesson.js'
import {gpuStatus} from './gpu.js'
import {FPS,duration,hasSavedView} from './edit.js'
import {prepare,draw,mix,stopSound,media} from './media.js'
import {adaptAspect} from './framing.js'
import {meshFor} from './solid.js'
import {isNativeMode,nativeCapability} from './native-avc.js'

// Render at delivery resolution, independent of the CSS size, preview scale or
// monitor refresh rate. Keep at most two unacknowledged frames in flight.
export async function render(p,{short=1080,mode='blood',audio='aac',file=null,audioSources,signal,progress=()=>{},onFrame}={}){
  if(p.interview&&!audioSources){
    const {draftAudio}=await import('./interview-batch.js')
    audioSources=await draftAudio(p,{signal})
  }
  const start=performance.now(),frames=duration(p),long=short*16/9
  const [width,height]=p.tall?[short,long]:[long,short]
  let nativeCache=false
  if(isNativeMode(mode)){
    const capability=await nativeCapability()
    if(!capability)throw Error('Native Blood export needs the local Studio launcher and compiled encoder. Choose a browser encoder to retry.')
    nativeCache=capability.cacheModes?.includes(mode==='native-compressed'?'balanced':'exact')===true
    if(frames>capability.maxFrames)throw Error('Native Blood export currently supports timelines up to 60 seconds. Choose a browser encoder for longer edits.')
  }
  const canvas=document.createElement('canvas')
  canvas.width=width; canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:mode!=='compact'})
  const worker=new Worker(new URL('./export-worker.js',import.meta.url),{type:'module'})
  let error,drawMs=0,seekMs=0,done=false
  const abortNative=()=>{if(isNativeMode(mode))worker.postMessage({type:'native-abort'})}
  signal?.addEventListener('abort',abortNative,{once:true})
  const queue=[],pool=videoPool()
  function failed(e){
    error=e
    for(const entry of queue.splice(0))entry.reject(e)
  }
  worker.onerror=e=>failed(Error(e.message||'The export worker stopped.'))
  worker.onmessage=({data})=>{
    if(data.type==='error')return failed(Error(data.error))
    queue.shift()?.resolve(data)
  }
  function post(message,transfer=[]){
    if(error)throw error
    const promise=new Promise((resolve,reject)=>{
      worker.postMessage(message,transfer)
      queue.push({resolve,reject})
    })
    promise.catch(()=>{}) // An earlier in-flight frame can fail before this one.
    return promise
  }
  const ack=m=>progress({...m,frames,elapsed:performance.now()-start})
  try{
    stopSound(); signal?.throwIfAborted()
    await post({type:'start',width,height,fps:FPS,mode,audio,frames,file,nativeCache,accelerated:/webgl|webgpu/i.test(gpuStatus())})
    signal?.throwIfAborted()
    const pcm=await mix(p,audioSources)
    let prev
    for(let i=0;i<frames;i++){
      signal?.throwIfAborted()
      const t=performance.now()
      await prepare(p,i,false,mode!=='compact'?ctx:null,pool)
      const a=performance.now()
      seekMs+=a-t
      draw(ctx,p,i)
      const key=mode!=='compact'?'pixels':'frame'
      const packet=key==='pixels'?ctx.getImageData(0,0,width,height).data.buffer:
        new VideoFrame(canvas,{timestamp:Math.round(i*1e6/FPS),duration:Math.round((i+1)*1e6/FPS)-Math.round(i*1e6/FPS)})
      drawMs+=performance.now()-a
      const current=post({type:'frame',i,[key]:packet},[packet])
      if(onFrame)await onFrame(canvas,i)
      if(prev)ack(await prev)
      prev=current
    }
    ack(await prev); signal?.throwIfAborted()
    const result=await post({type:'finish',pcm},pcm?[pcm]:[])
    if(isNativeMode(mode))ack({...result,processed:frames,size:result.bytes})
    done=true
    return {...result,sequentialFrames:pool.decoded,drawMs,seekMs,width,height,elapsed:performance.now()-start}
  }catch(e){
    signal?.throwIfAborted()
    throw e
  }finally{
    signal?.removeEventListener('abort',abortNative)
    if(!done&&!error)try{await post({type:'cancel'})}catch{}
    pool.close()
    worker.terminate()
  }
}
const mb=n=>(n/1e6).toFixed(1)+' MB'
// X web upload limits: H.264 with AAC-LC or no sound, 512 MB, 25 Mbps, 1920 × 1200.
function forX(r){
  const mbps=r.bytes*8/(r.frames/FPS)/1e6,issues=[]
  if(r.audio==='ALAC')issues.push('ALAC audio')
  if(r.bytes>512e6)issues.push('larger than 512 MB')
  if(mbps>25)issues.push(mbps.toFixed(0)+' Mbps, above 25 Mbps')
  if(Math.max(r.width,r.height)>1920||Math.min(r.width,r.height)>1200)issues.push('larger than 1920 × 1200')
  return issues.length?'Not ready for X: '+issues.join(', ')+'. Choose Compact.':'Ready for X · faststart MP4 · '+mbps.toFixed(1)+' Mbps'
}
// Paired delivery uses two independent compositor passes. Keep the first
// download available while the second runs, including cancellation or failure.
async function renderPair({p,modal,title,close,refresh},mode,short,base,audio){
  const controller=new AbortController(),{signal}=controller
  const frames=duration(p)
  title('Rendering two movies','<progress id="progress" value="0" max="'+2*frames+'"></progress><p id="info" role="status"></p><div id="pairFiles"></div><footer><button id="cancel">Cancel export</button></footer>')
  const get=id=>modal.querySelector('#'+id)
  const cancel=get('cancel'),info=get('info'),bar=get('progress'),files=get('pairFiles')
  const stop=()=>{
    controller.abort()
    cancel.disabled=true
    info.textContent='Stopping export…'
  }
  modal.oncancel=e=>{e.preventDefault();stop()}
  cancel.onclick=stop
  const views=[
    {label:'Wide 16:9',name:'wide',id:'downloadWide'},
    {label:'Vertical 9:16',name:'vertical',id:'downloadTall'}
  ]
  let heading
  try{
    for(const [i,view] of views.entries()){
      signal.throwIfAborted()
      const project=structuredClone(p)
      const destTall=i===1, first=!hasSavedView(project,destTall), from=project.tall
      changeView(project,destTall)
      if(first&&from!==destTall){
        adaptAspect(project,from,c=>{
          try{if(c.design)return meshFor(c.design)}catch{}
          return media.get(c.src)?.mesh||null
        })
      }
      const label=(i+1)+' of 2 · '+view.label+' · '
      info.textContent=label+'Preparing audio and video…'
      const result=await render(project,{short,mode,audio,signal,progress:m=>{
        if(signal.aborted)return
        bar.value=i*frames+m.processed
        info.textContent=label+(m.processed===frames?'Finalizing movie…':
          m.processed+' / '+frames+' frames · '+mb(m.size))
      }})
      signal.throwIfAborted()
      if(!result.blob||result.blob.size>512*1024**2)throw Error('This movie exceeds the 512 MiB download limit. Try Compact or export one view at a time.')
      const link=document.createElement('a'),row=document.createElement('p')
      const url=URL.createObjectURL(result.blob)
      modal.addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),30000),{once:true})
      link.id=view.id
      link.href=url
      link.download=base+'-'+view.name+'.mp4'
      link.textContent='Download '+view.label+' MP4'
      row.append(link,document.createElement('br'),
        result.width+' × '+result.height+' · '+result.frames+' frames · '+mb(result.bytes)+' · '+(result.elapsed/1000).toFixed(2)+' s render',
        document.createElement('br'),forX(result))
      files.append(row)
      if(i===0)cancel.textContent='Cancel vertical'
    }
    heading='Two movies ready'
    info.textContent='Download both files before closing this window.'
  }catch(e){
    if(signal.aborted&&!files.childElementCount){close();return}
    heading=files.childElementCount?'Wide movie ready':'Export stopped'
    info.textContent=signal.aborted?'Vertical export cancelled. Download the wide file before closing.':
      (files.childElementCount?'Vertical export stopped. ':'')+e.message
  }finally{
    modal.oncancel=null
    if(heading){
      bar.hidden=true
      modal.querySelector('h2').textContent=heading
      cancel.id='done'
      cancel.textContent='Done'
      cancel.disabled=false
      cancel.onclick=close
    }
    refresh()
  }
}

export function exportPanel({p,modal,title,close,refresh,esc},benchmark=false){
  let audioSources
  if(benchmark)({p,audioSources}=benchmarkScene())
  const time=duration(p)/FPS
  const base=(p.name||'Take One').replace(/[^\w .-]+/g,'-')
  const filename=base+(p.tall?'-vertical':'')+'.mp4'
  title(benchmark?'1080p benchmark':'Export MP4','<label class="row">Resolution<select id="size">'+[1080,720,360].map(s=>{
    const dims=[s*16/9,s]
    return '<option value="'+s+'">'+(p.tall?dims.reverse():dims).join(' × ')+' · 30 fps</option>'
  }).join('')+'</select></label><label class="row">Encoder<select id="encoder"><option value="compact">Compact · browser H.264</option><option value="balanced">Blood · Compressed H.264</option><option value="blood">Blood · Exact YUV</option></select></label><label class="row">Audio<select id="audio"><option value="aac">AAC-LC · for X and players</option><option value="alac">ALAC · lossless master</option></select></label><p id="note"></p><p>'+time.toFixed(2)+' seconds · '+duration(p)+' frames · '+(window.showSaveFilePicker?'Direct to disk':'In-memory download, 512 MiB limit')+'</p><footer><button id="cancel">Cancel</button><button class="primary" id="run">Render MP4</button></footer>')
  const get=id=>modal.querySelector('#'+id)
  if(benchmark){
    get('size').disabled=true
    get('encoder').querySelector('[value=blood]').remove()
    get('encoder').value='balanced'
    get('size').parentElement.insertAdjacentHTML('beforebegin','<p>Render the drive gear with a test click every five seconds. Your current edit stays open. The renderer and timings appear after the export.</p>')
    get('run').textContent='Run benchmark'
    get('note').nextElementSibling.id='benchSummary'
    get('note').insertAdjacentHTML('beforebegin','<label class="row">Length<select id="benchLength"><option value="60">60 s · full test</option><option value="1">1 s · quick check</option></select></label>')
    get('benchLength').onchange=estimateLength
    function estimateLength(){
      get('benchSummary').textContent=(+get('benchLength').value*FPS)+' frames · '+(window.showSaveFilePicker?'Direct to disk':'In-memory download, 512 MiB limit')
      estimate()
    }
  }
  if(!benchmark){
    get('size').parentElement.insertAdjacentHTML('beforebegin','<label class="row">Output<select id="exportViews"><option value="single">Current view · '+(p.tall?'9:16':'16:9')+'</option><option value="both">Both · 16:9 and 9:16</option></select></label>')
    const output=get('exportViews'),summary=get('note').nextElementSibling
    const original=summary.textContent
    const labels=Array.from(get('size').options,o=>o.textContent)
    output.value=p.delivery==='both'?'both':'single'
    output.onchange=()=>{
      const pair=output.value==='both'
      Array.from(get('size').options).forEach((o,i)=>o.textContent=pair?o.value+'p · 30 fps':labels[i])
      get('run').textContent=pair?'Render both':'Render MP4'
      summary.textContent=pair?time.toFixed(2)+' seconds each · Two local downloads, wide first. Each MP4 must fit in 512 MiB. Check both views for framing before sharing.':original
    }
    output.onchange()
  }
  const estimate=()=>{
    const time=benchmark?+get('benchLength').value:duration(p)/FPS
    const s=+get('size').value
    get('note').textContent=isNativeMode(get('encoder').value)?
      'Experimental native Blood encodes the existing browser-composited frames through the local launcher; nothing leaves this computer. '+(get('encoder').value==='native'?'Exact YUV master; large files. ':'Compressed H.264; more CPU work, smaller files. ')+'Up to 60 seconds. Total export time also depends on footage and scene composition.':
      get('encoder').value==='balanced'?
      'Blood compresses changes between frames on your device. More CPU time, smaller files than Exact YUV. Allow space for up to '+mb(time*96e6*(s/1080)**2)+'. For X and social video, choose Compact.':
      get('encoder').value==='blood'?
      'A master copy. Blood WebAssembly encodes exact 4:2:0 video locally. Full motion can use up to about '+mb(time*96e6*(s/1080)**2)+' here. Not for upload. For sharing, choose Compact.':
      'X-ready default: browser H.264 at up to 18 Mbps, in a faststart MP4 that X accepts. Blood packages the MP4. Other encoders stay available.'
    get('note').textContent+=get('audio').value==='aac'?
      ' Audio is AAC-LC, 192 kbps stereo, from your browser’s encoder where it has one, otherwise from Blood.':
      ' ALAC audio is lossless but X and many players reject it.'
  }
  // The static GitHub Pages Studio has no native service. Discover only the
  // fixed local launcher, and preserve the selected Compact default.
  const encoder=get('encoder')
  nativeCapability().then(cap=>{
    if(!cap||!modal.open||get('encoder')!==encoder)return
    if(!benchmark&&duration(p)>cap.maxFrames)return
    for(const [value,label] of [['native','Native Blood (experimental) · Exact YUV'],['native-compressed','Native Blood (experimental) · Compressed H.264']]){
      const option=document.createElement('option')
      option.value=value;option.textContent=label;encoder.append(option)
    }
  })
  estimate();get('size').onchange=get('encoder').onchange=get('audio').onchange=estimate
  get('cancel').onclick=close
  get('run').onclick=async()=>{
    const mode=get('encoder').value,short=+get('size').value,audio=get('audio').value
    if(!benchmark&&get('exportViews').value==='both')
      return renderPair({p,modal,title,close,refresh},mode,short,base,audio)
    if(benchmark)({p,audioSources}=benchmarkScene(+get('benchLength').value))
    const name=benchmark?'Drive-gear-'+mode+'-'+duration(p)/FPS+'s.mp4':filename
    let file
    try{
      if(window.showSaveFilePicker)file=await window.showSaveFilePicker({suggestedName:name,types:[{description:'MP4 movie',accept:{'video/mp4':['.mp4']}}]})
    }catch(e){
      if(e.name==='AbortError')return
      get('note').textContent='Cannot open the disk destination. '+e.message
      return
    }
    const controller=new AbortController()
    title('Rendering locally','<progress id="progress" value="0" max="'+duration(p)+'"></progress><p id="info">Preparing audio and video…</p><footer><button id="cancel">Cancel export</button></footer>')
    modal.oncancel=e=>{e.preventDefault();controller.abort()}
    get('cancel').onclick=()=>controller.abort()
    try{
      const r=await render(p,{short,mode,audio,file,audioSources,signal:controller.signal,progress:m=>{
        get('progress').value=m.processed
        get('info').textContent=m.processed+' / '+m.frames+' frames · '+(m.processed*1000/m.elapsed).toFixed(1)+' fps · '+mb(m.size)
        if(m.processed===m.frames){get('cancel').disabled=true;get('info').textContent='Finalizing movie…'}
      }})
      title('Movie ready','<p>'+r.width+' × '+r.height+' · '+r.frames+' frames · '+mb(r.bytes)+'<br>H.264 · '+(r.audio==='none'?'Silent':r.audio+' stereo')+' · '+(r.elapsed/1000).toFixed(2)+' s render time<br>'+forX(r)+'</p><footer>'+(r.blob?'<a id="download">Download MP4</a>':'<span>Saved to '+esc(file.name)+'</span>')+'<span class="push"></span><button id="done">Done</button></footer>')
      if(r.blob){
        const url=URL.createObjectURL(r.blob)
        get('download').href=url;get('download').download=name
        modal.addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),30000),{once:true})
      }
      const rate=r.frames*1000/r.elapsed
      const stats=document.createElement('p')
      stats.textContent=(r.backend||gpuStatus()+' scene')+' · '+rate.toFixed(2)+' fps rendered · '+(r.frames/FPS*1000/r.elapsed).toFixed(2)+'× real time'
      get('done').parentElement.before(stats)
      if(benchmark){
        const {blob,...report}=r
        Object.assign(report,{mode,backend:r.backend||gpuStatus(),fps:rate,timelineFPS:FPS,directToDisk:!!file})
        const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
        const link=document.createElement('a')
        link.id='benchReport';link.href=url;link.download=name.replace('.mp4','.json')
        link.textContent='Save timing report (.json)'
        stats.after(link)
        modal.addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),30000),{once:true})
      }
      get('done').onclick=close
    }catch(e){
      if(e.name==='AbortError')close()
      else{
        title('Export stopped','<p>'+esc(e.message)+'</p><footer><button id="done">Close</button></footer>')
        get('done').onclick=close
      }
    }finally{modal.oncancel=null;refresh()}
  }
}
