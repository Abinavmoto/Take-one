// Applied inside the clip's transform, opacity and filter scope.
export function renderInset(ctx,w,h,c,img){
  const iw=img.displayWidth||img.videoWidth||img.naturalWidth||img.width
  const ih=img.displayHeight||img.videoHeight||img.naturalHeight||img.height
  if(!(iw&&ih))return
  const tall=h>w,unit=Math.min(w,h)/1080
  const width=w*(tall ? .39 : .255),height=width*(tall ? 1 : .75)
  const gap=52*unit,x=c.inset==='left'?gap:w-width-gap
  const y=h-height-(tall?h*.15:gap)
  const scale=Math.max(width/iw,height/ih)
  const sw=width/scale,sh=height/scale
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
      ctx.drawImage(img,(iw-sw)/2,(ih-sh)/2,sw,sh,x,y,width,height)
    }finally{ctx.restore()}
    ctx.lineWidth=4*unit;ctx.strokeStyle='#ffffffe0';ctx.stroke()
  }finally{ctx.restore()}
}
