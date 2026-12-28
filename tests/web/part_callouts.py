"""3D part callouts: OBJ part names, projection, occlusion, picking and drawing.

CHROMIUM=/path/to/browser python3 tests/web/part_callouts.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2] / 'docs' / 'studio'
TEST = r"""async ()=>{
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const M=await import('./model.js'),D=await import('./media.js'),E=await import('./edit.js')
  await (await import('./motion.js')).openMotion()
  // Two cubes named by o and g. The second cube sits behind the first
  // along +Z, so a camera looking from +Z sees only the front cube.
  const cube=(x,y,z,s,base)=>{
    const v=[],f=[]
    for(const a of [-s,s])for(const b of [-s,s])for(const c of [-s,s])v.push(`v ${x+a} ${y+b} ${z+c}`)
    for(const q of [[1,2,4,3],[5,7,8,6],[1,5,6,2],[3,4,8,7],[1,3,7,5],[2,6,8,4]])f.push('f '+q.map(i=>i+base).join(' '))
    return [v,f]
  }
  const [v1,f1]=cube(0,0,10,4,0),[v2,f2]=cube(0,0,-10,4,8),[v3,f3]=cube(30,0,0,2,16)
  const obj=['# test',...v1,...v2,...v3,'o Front cube',...f1,'g Back cube',...f2,'o',...f3].join('\n')
  const mesh=M.parseOBJ(obj)
  check(JSON.stringify(mesh.parts)==='[{"name":"Front cube","start":0,"end":36},{"name":"Back cube","start":36,"end":72}]','Part ranges '+JSON.stringify(mesh.parts))
  check(!M.parseOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3').parts,'Unnamed OBJ should have no parts')
  check(JSON.stringify(M.modelParts({mesh}))==='["Front cube","Back cube"]','Part list')
  const view={mesh,orbit:0,tilt:0,zoom:1,speed:0}
  const front=M.locatePart(960,540,0,view,'Front cube'),back=M.locatePart(960,540,0,view,'Back cube')
  check(front.visible===1,'Front cube should be visible '+front.visible)
  check(back.visible<.5,'Back cube should be mostly hidden '+back.visible)
  check(Math.abs(front.x-back.x)<8&&Math.abs(front.y-back.y)<8,'Coaxial anchors '+JSON.stringify([front,back]))
  const turned=M.locatePart(960,540,0,{...view,orbit:180},'Back cube')
  check(turned.visible===1,'Orbit should reveal the back cube')
  const hit=M.pickPart(960,540,0,view,front.x,front.y)
  check(hit.name==='Front cube','Pick nearest part')
  check(Math.abs(hit.point[2]-14)<.01&&Math.abs(hit.point[0])<.5&&Math.abs(hit.point[1])<.5,'Picked surface point '+hit.point)
  check(M.pickPart(960,540,0,{...view,orbit:180},turned.x,turned.y).name==='Back cube','Pick after orbit')
  check(M.pickPart(960,540,0,view,5,5)===null,'Pick empty space')
  // A picked point on the front face hides behind its own cube from the back.
  const face=M.locatePart(960,540,0,view,'Front cube',hit.point)
  check(face.visible===1&&Math.hypot(face.x-front.x,face.y-front.y)<3,'Surface anchor '+JSON.stringify(face))
  check(M.locatePart(960,540,0,{...view,orbit:180},'Front cube',hit.point).visible===0,'Own part should hide a far-side point')
  check(M.locatePart(960,540,0,view,'Missing')===null,'Unknown part')
  // Orbit keyframes move the anchor. The callout is drawn at the projected point.
  const asset=await D.ingest(new Blob([obj]),'cubes.obj')
  const p=E.project(false)
  const model=E.make('model','cubes',0,60,{...E.modelDefaults,speed:0,src:asset.id,
    keys:[{at:0,orbit:-60,tilt:10,zoom:1},{at:59,orbit:60,tilt:10,zoom:1}]})
  const callout=E.make('text','Front',0,60,{color:'#00ff00',size:38,
    motion:{kind:'arrow',span:60,part:'Front cube',targetX:.5,targetY:.5,labelX:.2,labelY:-.2,occlude:true}})
  p.tracks[2].clips=[model];p.tracks[0].clips=[callout]
  const c=document.createElement('canvas');c.width=960;c.height=540
  const g=c.getContext('2d',{willReadFrequently:true})
  const green=(x,y,r=6)=>{
    const d=g.getImageData(x-r,y-r,2*r+1,2*r+1).data
    for(let i=0;i<d.length;i+=4)if(d[i+1]>200&&d[i]<120&&d[i+2]<120)return true
    return false
  }
  const seen=[]
  for(const f of [20,40]){
    const q=E.evaluated(model,f),at=M.locatePart(960,540,E.source(model,f)/E.FPS,D.modelParams(q),'Front cube')
    await D.prepare(p,f);D.draw(g,p,f)
    check(green(Math.round(at.x),Math.round(at.y)),'Callout dot missing at frame '+f)
    seen.push(Math.round(at.x))
  }
  check(seen[0]!==seen[1],'Anchor did not move with orbit keyframes')
  // Hidden behind the other cube: the callout fades out.
  callout.motion.part='Back cube'
  model.keys=[];model.orbit=0;model.tilt=0
  await D.prepare(p,30);D.draw(g,p,30)
  const hidden=M.locatePart(960,540,1,D.modelParams(model),'Back cube')
  check(!green(Math.round(hidden.x),Math.round(hidden.y),40),'Hidden part callout still drawn')
  callout.motion.occlude=false
  D.draw(g,p,30)
  check(green(Math.round(hidden.x),Math.round(hidden.y)),'Callout should show with fading disabled')
  // Two callouts on nearby anchors: the second label moves clear of the first.
  const boxes=[]
  const box=g.roundRect;g.roundRect=function(x,y,w,h,...r){if(w>30&&h>30)boxes.push([x,y,w,h]);return box.call(this,x,y,w,h,...r)}
  const second=E.make('text','Back',0,60,{color:'#00ff00',size:38,motion:{...callout.motion}})
  p.tracks[1].type='text';p.tracks[1].clips=[second]
  D.draw(g,p,30);g.roundRect=box
  check(boxes.length===2,'Expected two labels '+boxes.length)
  const [a,b]=boxes
  check(a[1]+a[3]<=b[1]||b[1]+b[3]<=a[1],'Labels overlap '+JSON.stringify(boxes))
  return 'ok'
}"""


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=ROOT)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=['--disable-dev-shm-usage'])
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(e))
        page.goto(f'http://127.0.0.1:{server.server_port}/media.js')
        print('part callouts', page.evaluate(TEST))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
