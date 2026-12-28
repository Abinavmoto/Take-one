import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {changeView,hasSavedView,make,project} from '../../docs/studio/edit.js'
import {
  adaptAspect,canvasSize,fitModelClip,fitRect,modelUnionBox,overlayInSafeArea,
  remapOverlays,safeRect
} from '../../docs/studio/framing.js'

function cubeMesh(){
  const vertices=[
    -1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1,
    -1,-1,1, 1,-1,1, 1,1,1, -1,1,1
  ]
  return {vertices,indices:[0,1,2]}
}

function tallArm(){
  // A tall thin assembly similar to a desktop robot arm, in millimetres.
  const vertices=[]
  for(const x of [-20,20]) for(const y of [0,250]) for(const z of [-30,180]) vertices.push(x,y,z)
  return {vertices,indices:[0,1,2]}
}

test('safe-area boxes stay inside the frame and leave room for vertical platform chrome',()=>{
  const [ww,wh]=canvasSize(false), [tw,th]=canvasSize(true)
  const wide=safeRect(ww,wh,'title',false), tall=safeRect(tw,th,'title',true)
  assert.ok(wide.x>0 && wide.y>0 && wide.x+wide.w<ww && wide.y+wide.h<wh)
  assert.ok(tall.y+tall.h<th*.80)
  assert.ok(tall.x+tall.w<tw*.86)
  const fit=fitRect(tw,th,true)
  assert.ok(fit.w<tw && fit.h<th)
  assert.ok(fit.y+fit.h<=tall.y+tall.h+1)
})

test('Fit to frame keeps a zoomed or scaled model inside the padded 9:16 box',()=>{
  const mesh=tallArm()
  const clip=make('model','arm',0,90,{zoom:2,scale:1.6,x:12,y:-8,speed:0,orbit:-20,tilt:14})
  const [w,h]=canvasSize(true)
  const before=modelUnionBox(clip,mesh,w,h)
  assert.ok(before.x<0 || before.y<0 || before.x+before.w>w || before.y+before.h>h)
  fitModelClip(clip,mesh,{tall:true})
  const after=modelUnionBox(clip,mesh,w,h)
  const pad=fitRect(w,h,true)
  assert.ok(after.x>=pad.x-2, JSON.stringify(after))
  assert.ok(after.y>=pad.y-2, JSON.stringify(after))
  assert.ok(after.x+after.w<=pad.x+pad.w+2, JSON.stringify(after))
  assert.ok(after.y+after.h<=pad.y+pad.h+2, JSON.stringify(after))
  assert.ok(Math.abs(clip.x)<8)
  assert.ok(Math.abs(clip.y)<8)
})

test('Fit scales zoom keys together so a push-in keeps its shape',()=>{
  const mesh=cubeMesh()
  const clip=make('model','cube',0,60,{
    zoom:1,scale:1,speed:0,
    keys:[{at:0,zoom:1,orbit:-20,tilt:14},{at:59,zoom:1.2,orbit:10,tilt:8}]
  })
  fitModelClip(clip,mesh,{tall:true})
  const ratio=clip.keys[1].zoom/clip.keys[0].zoom
  assert.ok(Math.abs(ratio-1.2)<.02, ratio)
  assert.equal(clip.keys[1].orbit,10)
  assert.equal(clip.keys[0].tilt,14)
})

test('the first aspect switch fits models and lifts a bottom title into title-safe',()=>{
  const p=project(false)
  const mesh=tallArm()
  p.tracks[2].clips=[make('model','SO-101',0,60,{src:'arm',zoom:1.8,scale:1.4,speed:0,x:8,y:4})]
  p.tracks[0].clips=[make('text','Launch',0,60,{size:52,y:35,x:0,highlight:'Launch',color:'#ff594d'})]
  assert.equal(hasSavedView(p,true),false)
  changeView(p,true)
  adaptAspect(p,false,()=>mesh)
  const model=p.tracks[2].clips[0], title=p.tracks[0].clips[0]
  const [w,h]=canvasSize(true)
  const box=modelUnionBox(model,mesh,w,h)
  const pad=fitRect(w,h,true)
  assert.ok(box.x>=pad.x-3 && box.y>=pad.y-3)
  assert.ok(box.x+box.w<=pad.x+pad.w+3 && box.y+box.h<=pad.y+pad.h+3)
  assert.equal(overlayInSafeArea(title,true),true)
  changeView(p,false)
  assert.equal(p.tracks[0].clips[0].y,35)
  assert.equal(hasSavedView(p,true),true)
})

test('a later return to a saved view does not look like a first switch',()=>{
  const p=project(false)
  p.tracks[0].clips=[make('text','Wide title',0,30,{y:20,size:48})]
  changeView(p,true)
  p.tracks[0].clips[0].y=4
  changeView(p,false)
  assert.equal(p.tracks[0].clips[0].y,20)
  assert.equal(hasSavedView(p,true),true)
})

test('callout anchors are stored per aspect with the rest of the framing',()=>{
  const p=project(false)
  const callout=make('text','Gripper',0,40,{
    motion:{kind:'arrow',targetX:.5,targetY:.45,endX:.78,endY:.32,span:40}
  })
  p.tracks[0].clips=[callout]
  changeView(p,true)
  callout.motion.endX=.4
  callout.motion.endY=.18
  changeView(p,false)
  assert.equal(callout.motion.endX,.78)
  changeView(p,true)
  assert.equal(callout.motion.endX,.4)
})

test('part callouts keep their live anchor and scale the label offset',()=>{
  const p=project(false)
  const callout=make('text','Base',0,40,{
    motion:{kind:'arrow',part:'Base_SO101_v12_0',targetX:.5,targetY:.45,labelX:.14,labelY:-.13,span:40}
  })
  p.tracks[0].clips=[callout]
  changeView(p,true)
  adaptAspect(p,false)
  assert.equal(callout.motion.part,'Base_SO101_v12_0')
  assert.equal(callout.motion.targetX,.5)
  assert.equal(callout.motion.targetY,.45)
  assert.ok(Math.abs(callout.motion.labelX-.14*(960/540))<1e-9)
  assert.ok(Math.abs(callout.motion.labelY-(-.13*(540/960)))<1e-9)
  callout.motion.labelX=.2
  changeView(p,false)
  assert.equal(callout.motion.labelX,.14)
  changeView(p,true)
  assert.equal(callout.motion.labelX,.2)
})

test('remapOverlays pulls a caption out of the vertical platform band',()=>{
  const p=project(false)
  p.tall=true
  const title=make('text','Keep clear',0,30,{size:52,y:42,x:20})
  p.tracks[0].clips=[title]
  remapOverlays(p,{fromTall:true})
  assert.equal(overlayInSafeArea(title,true),true)
})

test('SO-101 vertices, once fitted, stay inside the vertical preview',()=>{
  const obj=process.env.SO101_OBJ
  if(!obj)return
  const vertices=[]
  for(const line of readFileSync(obj,'utf8').split(/\n/)){
    if(!line.startsWith('v '))continue
    const [,x,y,z]=line.split(/\s+/)
    vertices.push(+x,+y,+z)
  }
  const mesh={vertices,indices:[0,1,2]}
  const clip=make('model','SO-101',0,30,{zoom:1.7,scale:1.3,speed:.35,orbit:-29,tilt:16})
  fitModelClip(clip,mesh,{tall:true})
  const [w,h]=canvasSize(true)
  const box=modelUnionBox(clip,mesh,w,h)
  assert.ok(box.x>=-1 && box.y>=-1 && box.x+box.w<=w+1 && box.y+box.h<=h+1, JSON.stringify(box))
})
