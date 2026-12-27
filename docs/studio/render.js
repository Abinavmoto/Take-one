import {FPS,duration} from './edit.js'
import {prepare,draw,mix,stopSound} from './media.js'

// Render at delivery resolution, independent of the CSS size, preview scale or
// monitor refresh rate. Keep at most two unacknowledged frames in flight.
export async function render(p,{short=1080,mode='blood',file=null,signal,progress=()=>{},onFrame}={}){
  const start=performance.now(),frames=duration(p),long=short*16/9
  const [width,height]=p.tall?[short,long]:[long,short]
  const canvas=document.createElement('canvas')
  canvas.width=width; canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:mode==='blood'})
  const worker=new Worker(new URL('./export-worker.js',import.meta.url),{type:'module'})
  let error,drawMs=0,seekMs=0,done=false
  const queue=[]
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
    await post({type:'start',width,height,fps:FPS,mode,frames,file})
    const pcm=await mix(p)
    let prev
    for(let i=0;i<frames;i++){
      signal?.throwIfAborted()
      const t=performance.now()
      await prepare(p,i)
      const a=performance.now()
      seekMs+=a-t
      draw(ctx,p,i)
      const key=mode==='blood'?'pixels':'frame'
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
    done=true
    return {...result,drawMs,seekMs,width,height,elapsed:performance.now()-start}
  }finally{
    if(!done&&!error)try{await post({type:'cancel'})}catch{}
    worker.terminate()
  }
}
const mb=n=>(n/1e6).toFixed(1)+' MB'
export function exportPanel({p,modal,title,close,refresh,esc}){
  const time=duration(p)/FPS
  const filename=(p.name||'Take One').replace(/[^\w .-]+/g,'-')+(p.tall?'-vertical':'')+'.mp4'
  title('Export MP4','<label class="row">Resolution<select id="size">'+[1080,720,360].map(s=>{
    const dims=[s*16/9,s]
    return '<option value="'+s+'">'+(p.tall?dims.reverse():dims).join(' × ')+' · 30 fps</option>'
  }).join('')+'</select></label><label class="row">Encoder<select id="encoder"><option value="blood">Blood · H.264 master</option><option value="compact">Compact · browser H.264</option></select></label><p id="note"></p><p>'+time.toFixed(2)+' seconds · '+duration(p)+' frames · '+(window.showSaveFilePicker?'Direct to disk':'In-memory download, 512 MiB limit')+'</p><footer><button id="cancel">Cancel</button><button class="primary" id="run">Render MP4</button></footer>')
  const get=id=>modal.querySelector('#'+id)
  const estimate=()=>{
    const s=+get('size').value
    get('note').textContent=get('encoder').value==='blood'?
      'Blood WebAssembly encodes video and lossless ALAC audio locally. Full motion can use up to about '+mb(time*96e6*(s/1080)**2)+' here. For sharing, try Compact.':
      'Uses your browser’s H.264 encoder and AAC where supported, with ALAC as a fallback. Blood packages the MP4.'
  }
  estimate();get('size').onchange=get('encoder').onchange=estimate
  get('cancel').onclick=close
  get('run').onclick=async()=>{
    const mode=get('encoder').value,short=+get('size').value
    let file
    try{
      if(window.showSaveFilePicker)file=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'MP4 movie',accept:{'video/mp4':['.mp4']}}]})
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
      const r=await render(p,{short,mode,file,signal:controller.signal,progress:m=>{
        get('progress').value=m.processed
        get('info').textContent=m.processed+' / '+m.frames+' frames · '+(m.processed*1000/m.elapsed).toFixed(1)+' fps · '+mb(m.size)
        if(m.processed===m.frames){get('cancel').disabled=true;get('info').textContent='Finalizing movie…'}
      }})
      title('Movie ready','<p>'+r.width+' × '+r.height+' · '+r.frames+' frames · '+mb(r.bytes)+'<br>H.264 · '+(r.audio==='none'?'Silent':r.audio+' stereo')+' · '+(r.elapsed/1000).toFixed(2)+' s render time</p><footer>'+(r.blob?'<a id="download">Download MP4</a>':'<span>Saved to '+esc(file.name)+'</span>')+'<span class="push"></span><button id="done">Done</button></footer>')
      if(r.blob){
        const url=URL.createObjectURL(r.blob)
        get('download').href=url;get('download').download=filename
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
