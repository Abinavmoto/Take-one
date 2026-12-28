// Preview-only framing helpers. Guides never enter draw() or export.
// Camera math matches the mesh path in model.js so Fit uses the same picture.
import {all,evaluated,clamp} from './edit.js'
import {captionYForInset} from './inset.js'

const {sin,cos,PI,min,max,hypot} = Math
const TAU=PI*2, RAD=PI/180
const ZOOM_MIN=.5, ZOOM_MAX=2, SCALE_MIN=.05, SCALE_MAX=4

export const canvasSize=tall=>tall?[540,960]:[960,540]

// Fractions of the frame. Title-safe is the inner box for type.
// Vertical platform zones match typical Shorts / Reels / X chrome.
export function safeInsets(tall){
  return tall
    ? {action:{t:.05,r:.05,b:.05,l:.05}, title:{t:.10,r:.16,b:.22,l:.08},
       platform:{top:.08,bottom:.20,right:.14,left:.04}}
    : {action:{t:.05,r:.05,b:.05,l:.05}, title:{t:.10,r:.10,b:.10,l:.10},
       platform:null}
}

export function safeRect(w,h,kind,tall){
  const inset=safeInsets(tall)[kind]||safeInsets(tall).title
  return {x:w*inset.l, y:h*inset.t, w:w*(1-inset.l-inset.r), h:h*(1-inset.t-inset.b),
    l:inset.l, r:inset.r, t:inset.t, b:inset.b}
}

export function fitRect(w,h,tall,pad=.08){
  // Keep the model inside title-safe so captions and callouts have a margin.
  // Vertical title-safe already leaves the Shorts / Reels / X chrome clear.
  if(tall){
    const safe=safeRect(w,h,'title',true)
    return {x:safe.x, y:safe.y, w:safe.w, h:safe.h}
  }
  return {x:w*pad, y:h*pad, w:w*(1-2*pad), h:h*(1-2*pad)}
}

const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]

export function meshLocalPoints(mesh){
  const v=mesh?.vertices
  if(!Array.isArray(v)&&!(v instanceof Float32Array))return null
  if(v.length<3)return null
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<v.length;i++){
    lo[i%3]=min(lo[i%3],v[i]); hi[i%3]=max(hi[i%3],v[i])
  }
  const center=[(lo[0]+hi[0])*.5,(lo[1]+hi[1])*.5,(lo[2]+hi[2])*.5]
  const size=116/(hypot(hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2])||1)
  const pts=[]
  const step=v.length>90000?9:3
  for(let i=0;i<v.length;i+=step){
    pts.push([(v[i]-center[0])*size,(v[i+1]-center[1])*size,(v[i+2]-center[2])*size])
  }
  return pts
}

function mechanismPoints(p){
  const radius=Number.isFinite(p.radius)?p.radius:36
  const rod=Number.isFinite(p.rod)?p.rod:130
  const explode=clamp(p.explode??0,0,1)
  const R=max(62,radius+22)
  const left=-R, end=rod+radius+42+51*explode
  const pts=[]
  for(const x of [left,end])
    for(const y of [-radius-8,radius+8])
      for(const z of [-50*explode-24,88*explode+24])
        pts.push([x,y,z])
  return pts
}

function spherePoints(){
  const pts=[], r=58
  for(const x of [-r,r]) for(const y of [-r,r]) for(const z of [-r,r]) pts.push([x,y,z])
  return pts
}

function camera(w,h,p){
  const zoom=clamp(Number.isFinite(p.zoom)?p.zoom:1,ZOOM_MIN,ZOOM_MAX)
  const time=Number.isFinite(p.time)?p.time:0
  const angle=((p.rotation??0)*RAD+TAU*time*(p.speed??.35))%TAU
  const mesh=!!p.mesh
  const az=-(p.orbit??-20)*RAD+(mesh?angle:0), el=(p.tilt??14)*RAD
  const eye=[sin(az)*cos(el),sin(el),cos(az)*cos(el)]
  let right=[cos(az),0,-sin(az)], up=cross(eye,right)
  if(h>w&&!mesh){const swap=right;right=up.map(n=>-n);up=swap}
  const radius=Number.isFinite(p.radius)?p.radius:36
  const rod=Number.isFinite(p.rod)?p.rod:130
  const explode=clamp(p.explode??0,0,1)
  const R=max(62,radius+22), left=-R, end=rod+radius+42+51*explode
  const center=mesh?[0,0,0]:[(left+end)*.5,0,-4]
  const half=mesh?58:(end-left)*.5
  const major=mesh?min(w,h)*.82:min(max(w,h)*(h>w?.78:.87),min(w,h)*1.56)
  return {right,up,eye,center,k:major*.5/half*zoom,w,h,mesh}
}

function project(pt,cam){
  const x=pt[0]-cam.center[0], y=pt[1]-cam.center[1], z=pt[2]-cam.center[2]
  const depth=cam.eye[0]*x+cam.eye[1]*y+cam.eye[2]*z
  const inv=1/(1-depth*.00057)
  return [
    cam.w*.5+cam.k*inv*(cam.right[0]*x+cam.right[1]*y+cam.right[2]*z),
    cam.h*.472-cam.k*inv*(cam.up[0]*x+cam.up[1]*y+cam.up[2]*z)
  ]
}

function applyClip(sx,sy,c,w,h){
  const scale=Number.isFinite(c.scale)?c.scale:1
  return [
    w*(.5+(c.x||0)/100)+scale*(sx-w/2),
    h*(.5+(c.y||0)/100)+scale*(sy-h/2)
  ]
}

function poseAt(c,frame){
  return evaluated(c,clamp(frame,c.start,c.start+c.len-1))
}

function sampleFrames(c){
  const frames=new Set([c.start,c.start+c.len-1])
  for(const key of c.keys||[]){
    const f=c.start+(key.at-(c.off||0))
    if(f>=c.start&&f<c.start+c.len)frames.add(f)
  }
  if((c.speed??.35)!==0){
    const step=Math.max(1,Math.round((c.len-1)/24))
    for(let f=c.start;f<c.start+c.len;f+=step) frames.add(f)
  }
  return [...frames]
}

function pointsFor(c,mesh){
  if(mesh){
    const local=meshLocalPoints(mesh)
    if(local?.length)return local
  }
  if(c.design)return spherePoints()
  if(c.src)return spherePoints()
  return mechanismPoints(c)
}

export function modelScreenBox(c,mesh,w,h,frame=c.start){
  const q=poseAt(c,frame)
  const params={...c,...q,mesh:mesh||c.mesh,time:((c.off||0)+frame-c.start)/30}
  const cam=camera(w,h,params)
  const pts=pointsFor({...c,...q},mesh)
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const pt of pts){
    const [sx,sy]=applyClip(...project(pt,cam),q,w,h)
    x0=min(x0,sx); y0=min(y0,sy); x1=max(x1,sx); y1=max(y1,sy)
  }
  if(!Number.isFinite(x0))return {x:w*.25,y:h*.25,w:w*.5,h:h*.5}
  return {x:x0,y:y0,w:x1-x0,h:y1-y0}
}

export function modelUnionBox(c,mesh,w,h){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const frame of sampleFrames(c)){
    const box=modelScreenBox(c,mesh,w,h,frame)
    x0=min(x0,box.x); y0=min(y0,box.y)
    x1=max(x1,box.x+box.w); y1=max(y1,box.y+box.h)
  }
  return {x:x0,y:y0,w:x1-x0,h:y1-y0}
}

function setZoom(c,zoom){
  const next=clamp(zoom,ZOOM_MIN,ZOOM_MAX)
  const base=Number.isFinite(c.zoom)?c.zoom:1
  const ratio=base?next/base:1
  c.zoom=next
  for(const key of c.keys||[]){
    if(key.zoom!==undefined)key.zoom=clamp(key.zoom*ratio,ZOOM_MIN,ZOOM_MAX)
  }
}

function setScale(c,scale){
  const next=clamp(scale,SCALE_MIN,SCALE_MAX)
  const base=Number.isFinite(c.scale)?c.scale:1
  const ratio=base?next/base:1
  c.scale=next
  for(const key of c.keys||[]){
    if(key.scale!==undefined)key.scale=clamp(key.scale*ratio,SCALE_MIN,SCALE_MAX)
  }
}

function centerClip(c){
  const dx=-(c.x||0), dy=-(c.y||0)
  c.x=0; c.y=0
  for(const key of c.keys||[]){
    if(key.x!==undefined)key.x=clamp(key.x+dx,-100,100)
    if(key.y!==undefined)key.y=clamp(key.y+dy,-100,100)
  }
}

// Fit the base framing, then scale every zoom (and scale) key by the same
// ratio so a push-in stays a push-in. Orbit and tilt keys stay as they are.
export function fitModelClip(c,mesh,{tall=false,pad=.08}={}){
  if(!c||c.kind!=='model')return c
  const [w,h]=canvasSize(tall)
  const probe={...c,x:0,y:0,scale:1,zoom:1,keys:(c.keys||[]).map(k=>({...k,x:0,y:0,scale:1,zoom:1}))}
  const box=modelUnionBox(probe,mesh,w,h)
  const target=fitRect(w,h,tall,pad)
  const needed=min(target.w/max(box.w,1), target.h/max(box.h,1))
  let zoom=needed, scale=1
  if(zoom>ZOOM_MAX){scale=zoom/ZOOM_MAX; zoom=ZOOM_MAX}
  if(zoom<ZOOM_MIN){scale=zoom/ZOOM_MIN; zoom=ZOOM_MIN}
  setZoom(c,zoom)
  setScale(c,scale)
  centerClip(c)
  const fitted=modelUnionBox(c,mesh,w,h)
  const dx=((target.x+target.w/2)-(fitted.x+fitted.w/2))/w*100
  const dy=((target.y+target.h/2)-(fitted.y+fitted.h/2))/h*100
  c.x=clamp(dx,-100,100)
  c.y=clamp(dy,-100,100)
  for(const key of c.keys||[]){
    if(key.x!==undefined)key.x=clamp(key.x+c.x,-100,100)
    if(key.y!==undefined)key.y=clamp(key.y+c.y,-100,100)
  }
  return c
}

function overlaps(a,b,pad=0){
  return a.x<b.x+b.w+pad && a.x+a.w>b.x-pad && a.y<b.y+b.h+pad && a.y+a.h>b.y-pad
}

function textBox(c,w,h){
  const size=(c.size||52)*Math.min(w,h)/1080*(h>w?1.16:1)
  const lines=String(c.name||'').split('\n').length
  const tw=Math.min(w*.86, Math.max(80, String(c.name||'').length*size*.52))
  const th=Math.max(size*1.3, lines*size*1.26)
  const cx=w*(.5+(c.x||0)/100), cy=h*(.5+(c.y||0)/100)
  return {x:cx-tw/2,y:cy-th/2,w:tw,h:th,cx,cy}
}

function clampCenter(c,w,h,tall){
  const box=textBox(c,w,h)
  const safe=safeRect(w,h,'title',tall)
  const cx=clamp(box.cx, safe.x+box.w/2, safe.x+safe.w-box.w/2)
  const cy=clamp(box.cy, safe.y+box.h/2, safe.y+safe.h-box.h/2)
  c.x=clamp((cx/w-.5)*100,-100,100)
  c.y=clamp((cy/h-.5)*100,-100,100)
}

function moveOffModel(c,w,h,tall,model){
  if(!model)return
  const box=textBox(c,w,h)
  if(!overlaps(box,model,8))return
  const safe=safeRect(w,h,'title',tall)
  const top=safe.y+box.h/2
  const bottom=safe.y+safe.h-box.h/2
  const preferTop=(c.y||0)<0
  const cy=preferTop||bottom>model.y+model.h+box.h/2 ? (preferTop?top:bottom) : top
  const useTop=Math.abs(cy-top)<Math.abs((c.y||0)/100*h+h/2-top) || bottom<model.y
  const target=useTop?top:bottom
  c.y=clamp((target/h-.5)*100,-100,100)
  clampCenter(c,w,h,tall)
}

function remapCallout(c,w,h,tall,fromTall,before,after){
  const m=c.motion
  if(!m||!['arrow','measure'].includes(m.kind))return
  const [ow,oh]=canvasSize(fromTall)
  // Part callouts follow the named part. Keep their label offset and let
  // the live anchor do the rest after the model is fitted.
  if(m.part){
    if(Number.isFinite(m.labelX))m.labelX=clamp(m.labelX*(ow/w),-.4,.4)
    if(Number.isFinite(m.labelY))m.labelY=clamp(m.labelY*(oh/h),-.4,.4)
    return
  }
  if(before&&after&&before.w>1&&after.w>1){
    const map=(nx,ny)=>{
      const px=nx*ow, py=ny*oh
      const u=before.w>1?(px-before.x)/before.w:.5
      const v=before.h>1?(py-before.y)/before.h:.5
      return [(after.x+u*after.w)/w, (after.y+v*after.h)/h]
    }
    if(Number.isFinite(m.targetX)&&Number.isFinite(m.targetY)){
      const [x,y]=map(m.targetX,m.targetY)
      m.targetX=clamp(x,0,1); m.targetY=clamp(y,0,1)
    }
    if(m.kind==='measure'&&Number.isFinite(m.endX)&&Number.isFinite(m.endY)){
      const [x,y]=map(m.endX,m.endY)
      m.endX=clamp(x,0,1); m.endY=clamp(y,0,1)
    }
  }
  const safe=safeRect(w,h,'title',tall)
  let lx=(m.endX??.72)*w, ly=(m.endY??.5)*h
  if(m.kind==='arrow'){
    lx=clamp(lx, safe.x+24, safe.x+safe.w-24)
    ly=clamp(ly, safe.y+18, safe.y+safe.h-18)
    if(after&&lx>after.x&&lx<after.x+after.w&&ly>after.y&&ly<after.y+after.h){
      ly=after.y>safe.y+40 ? safe.y+28 : Math.min(safe.y+safe.h-28, after.y+after.h+28)
    }
    m.endX=lx/w; m.endY=ly/h
  }
}

export function remapOverlays(p,{fromTall,meshOf=()=>null,beforeBoxes}={}){
  const tall=!!p.tall
  const [w,h]=canvasSize(tall)
  const models=all(p).filter(c=>c.kind==='model')
  const merge=boxes=>boxes.reduce((a,b)=>a?{
    x:min(a.x,b.x), y:min(a.y,b.y),
    w:max(a.x+a.w,b.x+b.w)-min(a.x,b.x),
    h:max(a.y+a.h,b.y+b.h)-min(a.y,b.y)
  }:b,null)
  const union=merge(models.map(c=>modelUnionBox(c,meshOf(c),w,h)))
  const before=beforeBoxes?merge([...beforeBoxes.values()]):null
  const cam=all(p).find(c=>c.inset)
  const captions=p.tracks.find(t=>t.name==='Captions')
  if(cam&&captions){
    const y=captionYForInset(w,h,{side:cam.inset,lines:2})
    for(const c of captions.clips)c.y=y
  }
  for(const c of all(p)){
    if(c.kind!=='text')continue
    if(c.motion&&['wipe','dip'].includes(c.motion.kind))continue
    if(!c.motion||c.motion.kind==='title'){
      clampCenter(c,w,h,tall)
      moveOffModel(c,w,h,tall,union)
      for(const key of c.keys||[]){
        if(key.x!==undefined)key.x=c.x
        if(key.y!==undefined)key.y=c.y
      }
    }else if(['arrow','measure'].includes(c.motion.kind)){
      remapCallout(c,w,h,tall,fromTall,before,union)
    }
  }
}

export function snapshotModelBoxes(p,meshOf,tall){
  const [w,h]=canvasSize(tall)
  const boxes=new Map()
  for(const c of all(p)){
    if(c.kind==='model')boxes.set(c.id, modelUnionBox(c,meshOf(c),w,h))
  }
  return boxes
}

export function adaptAspect(p,fromTall,meshOf=()=>null){
  const before=snapshotModelBoxes(p,meshOf,fromTall)
  for(const c of all(p)){
    if(c.kind==='model')fitModelClip(c,meshOf(c),{tall:!!p.tall})
  }
  remapOverlays(p,{fromTall,meshOf,beforeBoxes:before})
}

export function overlayInSafeArea(c,tall){
  const [w,h]=canvasSize(tall)
  const box=textBox(c,w,h)
  const safe=safeRect(w,h,'title',tall)
  return box.x>=safe.x-1 && box.y>=safe.y-1 &&
    box.x+box.w<=safe.x+safe.w+1 && box.y+box.h<=safe.y+safe.h+1
}
