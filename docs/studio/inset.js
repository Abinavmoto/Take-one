import {clamp} from './edit.js'
import {focusAt} from './focus.js'

// Existing webcam clips have no explicit framing value.
export const clipFit=c=>c.fit??(c.inset?'cover':'contain')

// Share source-time focus, zoom and edge clamping between full frame and
// inset. Return the tracked point in canvas pixels before the clip transform.
export function renderPicture(ctx,w,h,c,img,at,x=0,y=0){
  const iw=img.displayWidth||img.videoWidth||img.naturalWidth||img.width
  const ih=img.displayHeight||img.videoHeight||img.naturalHeight||img.height
  if(!(iw&&ih))return null
  const focus=focusAt(c.tracking,at)
  const [fx,fy]=focus?[focus.x,focus.y]:c.focus||[.5,.5]
  const ratio=(clipFit(c)==='cover'?Math.max:Math.min)(w/iw,h/ih)*(c.tracking?.zoom||1)
  const width=iw*ratio,height=ih*ratio
  const place=(size,span,point)=>span<=size?(size-span)/2:clamp(size/2-point*span,size-span,0)
  const left=x+place(w,width,fx),top=y+place(h,height,fy)
  ctx.drawImage(img,left,top,width,height)
  return focus?{x:left+fx*width,y:top+fy*height}:null
}

// Pixel box of a camera inset. Captions use this so type stays off the picture.
export function insetBox(w,h,side='right'){
  const tall=h>w,unit=Math.min(w,h)/1080
  const width=w*(tall ? .39 : .255),height=width*(tall ? 1 : .75)
  const gap=52*unit,x=side==='left'?gap:w-width-gap
  const y=h-height-(tall?h*.15:gap)
  return {x,y,width,height,gap,unit}
}

// Caption offset from centre, in the same y units as clip.y. Two wrapped
// lines stay above the inset in both 16:9 and 9:16.
export function captionYForInset(w,h,{size=54,lines=2,side='right'}={}){
  const box=insetBox(w,h,side),tall=h>w
  const sz=size*Math.min(w,h)/1080*(tall?1.16:1)
  const total=Math.max(1,lines)*sz*1.42
  const margin=Math.max(10,16*box.unit)
  const centre=box.y-margin-total/2
  return clamp((centre/h-.5)*100,-18,12)
}

// Applied inside the clip's transform, opacity and filter scope.
export function renderInset(ctx,w,h,c,img,at=c.off??0){
  const {x,y,width,height,unit}=insetBox(w,h,c.inset)
  let anchor
  ctx.save()
  try{
    ctx.beginPath()
    ctx.roundRect(x,y,width,height,30*unit)
    ctx.save()
    ctx.shadowColor='#0009';ctx.shadowBlur=32*unit;ctx.shadowOffsetY=10*unit
    ctx.fillStyle='#18181b';ctx.fill()
    ctx.restore()
    ctx.save()
    try{
      ctx.clip()
      anchor=renderPicture(ctx,width,height,c,img,at,x,y)
    }finally{ctx.restore()}
    ctx.lineWidth=4*unit;ctx.strokeStyle='#ffffffe0';ctx.stroke()
  }finally{ctx.restore()}
  return anchor
}
