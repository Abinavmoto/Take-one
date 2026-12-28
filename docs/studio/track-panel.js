import {clamp,split,frameText} from './edit.js'
import {media} from './media.js'
import {trackSource,trackingPreview,trackingSegments} from './tracking.js'

export function trackPanel(api){
  const {modal,selected:c,title,commit,notify,close}=api
  const a=media.get(c?.src)
  if(c?.kind!=='video'||a?.kind!=='video')return notify('Select a video clip to track.')
  const controller=new AbortController(),{signal}=controller
  const zoom=c.tracking?.zoom??1.16
  title('Track motion',`
    <div class="row"><span>Covryn · Blood</span><code>${frameText(c.off)}</code></div>
    <canvas aria-label="Select a target on the first source frame" tabindex="0"
      style="display:block;max-width:100%;max-height:35vh;margin:auto;cursor:crosshair;touch-action:none;border-radius:5px"></canvas>
    <p>Click a detail or drag a box around it. Use the arrow keys to move it. A manual track stops at a scene change.</p>
    <div class="row"><button class="outline" data-auto disabled>Auto target</button><span data-target>Loading…</span></div>
    <label class="row">Follow zoom <input type="range" min="1" max="2.5" step=".01" value="${zoom}"><output></output></label>
    <p data-report role="status"></p>
    <div data-strip class="trackStrip" hidden aria-hidden="true"></div>
    <p data-segments class="trackLegend" hidden></p>
    <progress hidden max="100"></progress>
    <div class="row">
      <button class="outline" data-split hidden>Split scenes</button>
      <button class="outline" data-clear hidden>Clear tracking</button>
    </div>
    <footer><button data-cancel>Close</button><button class="primary" data-start disabled>Track clip</button></footer>`)
  const find=s=>modal.querySelector(s)
  const canvas=find('canvas'),ctx=canvas.getContext('2d'),report=find('[data-report]'),target=find('[data-target]')
  const slider=find('input'),output=find('output'),auto=find('[data-auto]'),start=find('[data-start]')
  const cancel=find('[data-cancel]'),splitButton=find('[data-split]'),clear=find('[data-clear]'),meter=find('progress')
  const strip=find('[data-strip]'),legend=find('[data-segments]')
  let preview,anchor=null,busy=false
  let seed=c.tracking?.path[0]?.at===c.off?c.tracking.seed??null:null
  const describe=()=>{
    const track=c.tracking
    clear.hidden=!track
    splitButton.hidden=true
    strip.hidden=legend.hidden=true
    strip.replaceChildren()
    if(!track){
      report.textContent='Automatic mode follows visual detail and picks a new target at scene changes.'
      return
    }
    const cuts=track.cuts.filter(f=>f>c.off&&f<c.off+c.len)
    const path=track.path.filter(p=>p.at>=c.off&&p.at<c.off+c.len)
    const good=path.filter(p=>p.confidence>=.2).length
    const segments=trackingSegments(path,cuts)
    report.textContent=`${good} of ${path.length} samples matched. ${cuts.length} likely scene change${cuts.length===1?'':'s'}.`+
      (cuts.length?' Check approximate source times '+cuts.slice(0,4).map(frameText).join(', ')+(cuts.length>4?'…':'.'):'')+
      (cuts.length&&track.seed?' Manual tracking stopped at the scene change. Split the clip and pick the target again for the next shot.':'')
    if(path.length){
      const marks=new Set(cuts)
      strip.hidden=false
      strip.setAttribute('aria-hidden','false')
      strip.setAttribute('role','img')
      strip.setAttribute('aria-label','Tracking strip from '+frameText(path[0].at)+' to '+frameText(path.at(-1).at))
      for(const point of path){
        const cell=document.createElement('i')
        cell.className=marks.has(point.at)?'cut':point.confidence>=.2?'tracked':'lost'
        cell.title=frameText(point.at)+' · '+(marks.has(point.at)?'scene change':point.confidence>=.2?'tracked':'lost')
        strip.append(cell)
      }
      legend.hidden=false
      legend.textContent=segments.map(s=>{
        if(s.status==='cut')return 'Cut at '+frameText(s.start)
        const label=s.status==='tracked'?'Tracked':'Lost'
        return s.start===s.end?label+' at '+frameText(s.start):label+' '+frameText(s.start)+'–'+frameText(s.end)
      }).join(' · ')
    }
    splitButton.hidden=cuts.length===0
    splitButton.textContent='Split at '+cuts.length+(cuts.length===1?' cut':' cuts')
    splitButton.onclick=()=>{
      commit(()=>{
        for(const at of [...cuts].reverse())split(api.p,c.id,c.start+at-c.off)
      })
      close()
      notify('Split the selected clip. Review the cut positions in the timeline.')
    }
  }
  describe()
  clear.onclick=()=>{
    commit(()=>{
      if(c.tracking.originalFit==null)delete c.fit
      else c.fit=c.tracking.originalFit
      delete c.tracking
    })
    close()
  }
  slider.oninput=()=>output.textContent=slider.valueAsNumber.toFixed(2)+'×'
  slider.oninput()
  slider.onchange=()=>{
    if(c.tracking&&slider.valueAsNumber!==c.tracking.zoom)commit(()=>c.tracking.zoom=slider.valueAsNumber)
  }
  function paint(){
    if(!preview)return
    ctx.drawImage(preview,0,0)
    if(seed){
      const x=(seed.x-seed.w/2)*canvas.width,y=(seed.y-seed.h/2)*canvas.height
      const w=seed.w*canvas.width,h=seed.h*canvas.height
      ctx.fillStyle='#08080a66';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(preview,x,y,w,h,x,y,w,h)
      ctx.lineWidth=Math.max(1,canvas.width/220)
      ctx.strokeStyle='#ff5146';ctx.strokeRect(x,y,w,h)
    }
    target.textContent=seed?'Manual region':'Automatic'
    auto.disabled=!seed||busy
  }
  function select(x,y,w=.24,h=.32){
    seed={x:clamp(x,w/2,1-w/2),y:clamp(y,h/2,1-h/2),w,h}
    paint()
  }
  function pos(e){
    const r=canvas.getBoundingClientRect()
    return [clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]
  }
  canvas.onpointerdown=e=>{
    if(busy||!preview||e.button!==0)return
    canvas.setPointerCapture(e.pointerId)
    anchor=pos(e)
    select(...anchor)
  }
  canvas.onpointermove=e=>{
    if(!anchor||busy)return
    const [x,y]=pos(e),[ax,ay]=anchor
    const w=Math.abs(ax-x),h=Math.abs(ay-y)
    if(w>=.045&&h>=.06)select((x+ax)/2,(y+ay)/2,w,h)
  }
  canvas.onpointerup=canvas.onpointercancel=()=>{anchor=null}
  canvas.onkeydown=e=>{
    if(!preview||busy)return
    const move={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
    if(!move)return
    e.preventDefault()
    select((seed?.x??.5)+move[0]/100,(seed?.y??.5)+move[1]/100,seed?.w,seed?.h)
  }
  auto.onclick=()=>{seed=null;paint()}
  cancel.onclick=()=>{controller.abort();close()}
  modal.addEventListener('close',()=>{if(!modal.open)controller.abort()},{once:true})
  modal.addEventListener('cancel',()=>controller.abort(),{signal})
  trackingPreview(a,c.off,signal).then(frame=>{
    if(signal.aborted)return
    preview=frame
    canvas.width=frame.width;canvas.height=frame.height
    paint();start.disabled=false
  }).catch(error=>{if(!signal.aborted)report.textContent=error.message})
  start.onclick=async()=>{
    if(busy)return
    busy=true
    anchor=null
    slider.disabled=clear.disabled=start.disabled=splitButton.disabled=auto.disabled=true
    cancel.textContent='Cancel'
    meter.hidden=false
    report.textContent='Reading the source…'
    try{
      const result=await trackSource(a,{start:c.off,len:c.len,seed,signal,progress:message=>{
        meter.value=parseInt(message.match(/(\d+)%/)?.[1]??0)
        report.textContent=message
      }})
      if(signal.aborted||api.selected!==c)return
      commit(()=>{
        // An unset fit follows the layout's default, even after retracking.
        const originalFit=c.tracking?c.tracking.originalFit:c.fit
        c.tracking={...result,seed,zoom:slider.valueAsNumber,originalFit}
        c.fit='cover'
      })
      describe()
      start.textContent='Track again'
      cancel.textContent='Done'
    }catch(error){
      if(!signal.aborted)report.textContent=error.message
      cancel.textContent='Close'
    }finally{
      busy=false
      slider.disabled=clear.disabled=start.disabled=splitButton.disabled=false
      meter.hidden=true
      paint()
    }
  }
}
