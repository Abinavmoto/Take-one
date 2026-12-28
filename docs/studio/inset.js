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

// Applied inside the clip's transform, opacity and filter scope.
export function renderInset(ctx,w,h,c,img,at=c.off??0){
  const tall=h>w,unit=Math.min(w,h)/1080
  const width=w*(tall ? .39 : .255),height=width*(tall ? 1 : .75)
  const gap=52*unit,x=c.inset==='left'?gap:w-width-gap
  const y=h-height-(tall?h*.15:gap)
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
