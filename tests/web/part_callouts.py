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
  check(front.visible===1&&!front.hidden,'Front cube should be visible '+front.visible)
  check(back.visible<.5&&back.hidden,'Back cube should be mostly hidden '+back.visible)
  check(Number.isFinite(back.vx)&&Number.isFinite(back.vy),'Hidden anchor still has a leader target')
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
  for(const f of [0,20,40]){
    const q=E.evaluated(model,f),at=M.locatePart(960,540,E.source(model,f)/E.FPS,D.modelParams(q),'Front cube')
    await D.prepare(p,f);D.draw(g,p,f)
    check(green(Math.round(at.x),Math.round(at.y),f===0?10:6),'Callout dot missing at frame '+f)
    seen.push(Math.round(at.x))
  }
  check(seen[1]!==seen[2],'Anchor did not move with orbit keyframes')
  // Hidden behind the other cube: the callout stays drawn, dimmer, with a
  // leader to a visible sample rather than vanishing.
  callout.motion.part='Back cube'
  model.keys=[];model.orbit=0;model.tilt=0
  await D.prepare(p,30);D.draw(g,p,30)
  const hidden=M.locatePart(960,540,1,D.modelParams(model),'Back cube')
  check(hidden.hidden,'Back cube centre should be hidden')
  const dim=(x,y,r=48)=>{
    const d=g.getImageData(Math.max(0,x-r),Math.max(0,y-r),2*r+1,2*r+1).data
    for(let i=0;i<d.length;i+=4)if(d[i+1]>90&&d[i+1]>d[i]+40&&d[i+1]>d[i+2]+40)return true
    return false
  }
  check(dim(Math.round(hidden.vx),Math.round(hidden.vy))||dim(Math.round(hidden.x),Math.round(hidden.y),80),'Hidden part callout vanished')
  callout.motion.occlude=false
  D.draw(g,p,30)
  check(green(Math.round(hidden.x),Math.round(hidden.y))||dim(Math.round(hidden.vx),Math.round(hidden.vy)),'Callout should show with fading disabled')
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

UI_OBJ = """# picker fixture
o Bracket
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 4 3 7 8
f 1 4 8 5
f 2 6 7 3
o Hex_Bolt_1
v 2.2 -0.3 0.3
v 2.8 -0.3 0.3
v 2.8 0.3 0.3
v 2.2 0.3 0.3
v 2.2 -0.3 -0.3
v 2.8 -0.3 -0.3
v 2.8 0.3 -0.3
v 2.2 0.3 -0.3
f 9 10 11 12
f 13 16 15 14
f 9 13 14 10
f 12 11 15 16
f 9 12 16 13
f 10 14 15 11
o Hex_Bolt_2
v 2.2 0.8 0.3
v 2.8 0.8 0.3
v 2.8 1.4 0.3
v 2.2 1.4 0.3
v 2.2 0.8 -0.3
v 2.8 0.8 -0.3
v 2.8 1.4 -0.3
v 2.2 1.4 -0.3
f 17 18 19 20
f 21 24 23 22
f 17 21 22 18
f 20 19 23 24
f 17 20 24 21
f 18 22 23 19
o Cover_Washer_1
v -2.6 -0.2 1.1
v -2.1 -0.2 1.1
v -2.1 0.2 1.1
v -2.6 0.2 1.1
f 25 26 27 28
o Cover_Washer_2
v -2.6 -0.2 -1.1
v -2.1 -0.2 -1.1
v -2.1 0.2 -1.1
v -2.6 0.2 -1.1
f 29 30 31 32
"""

UI = r"""async obj => {
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const api=window.takeone
  await api.ready
  await api.loadProject(await api.blankProject())
  const imported=await api.importFile({data:new TextEncoder().encode(obj).buffer,name:'picker.obj'})
  check(imported.parts.includes('Bracket'),'Imported parts '+imported.parts)
  const hide=document.querySelector('#hideFasteners')
  const search=document.querySelector('#calloutSearch')
  const part=document.querySelector('#calloutPart')
  check(hide&&hide.checked,'Hide fasteners should start on')
  const visible=()=>[...part.options].map(o=>o.value)
  check(visible().includes('Bracket'),'Bracket missing '+visible())
  check(!visible().some(n=>/bolt|washer/i.test(n)),'Fasteners still listed '+visible())
  hide.checked=false;hide.dispatchEvent(new Event('change'))
  check(visible().includes('Hex_Bolt_1')&&visible().includes('Cover_Washer_2'),'Fasteners hidden after toggle '+visible())
  check([...part.querySelectorAll('optgroup')].some(g=>/Hex Bolt \(2\)/.test(g.label)),'Repeated bolt names not grouped')
  check([...part.querySelectorAll('optgroup')].some(g=>/Cover Washer \(2\)/.test(g.label)),'Repeated washer names not grouped')
  hide.checked=true;hide.dispatchEvent(new Event('change'))
  search.value='bracket';search.dispatchEvent(new Event('input'))
  check(visible().length===1&&visible()[0]==='Bracket','Search did not filter '+visible())
  search.value='bolt';search.dispatchEvent(new Event('input'))
  check(visible().includes('Hex_Bolt_1')&&part.value==='Hex_Bolt_1','Search did not select a matching fastener '+visible()+' '+part.value)
  search.value='';search.dispatchEvent(new Event('input'))
  hide.checked=true;hide.dispatchEvent(new Event('change'))
  part.value='Bracket';part.dispatchEvent(new Event('change'))
  const labels=['Orbit °','Tilt °','Part','Find','Hide fasteners','Turns / s']
  for(const name of labels){
    const span=[...document.querySelectorAll('#properties span')].find(el=>el.textContent===name)
    check(span, 'Missing label '+name)
    const range=document.createRange();range.selectNodeContents(span)
    const tb=range.getBoundingClientRect(), row=span.closest('.row')||span.parentElement
    const rb=row.getBoundingClientRect()
    check(tb.width>8&&tb.right<=rb.right+1&&tb.left>=rb.left-1, name+' is truncated '+JSON.stringify({tw:tb.width,tr:tb.right,rr:rb.right}))
    check(span.scrollWidth<=span.clientWidth+1, name+' overflow '+span.scrollWidth+'/'+span.clientWidth)
  }
  const canvas=document.querySelector('#screen')
  const g=canvas.getContext('2d',{willReadFrequently:true})
  const white=()=>{
    const pix=g.getImageData(0,0,canvas.width,canvas.height).data
    let n=0
    for(let i=0;i<pix.length;i+=4)if(pix[i]>220&&pix[i+1]>220&&pix[i+2]>220)n++
    return n
  }
  const before=white()
  document.querySelector('#calloutText').value='Bracket'
  document.querySelector('#addCallout').click()
  await new Promise(r=>setTimeout(r,400))
  check(white()>before+20,'Callout missing on the first frame, white pixels '+white()+' vs '+before)
  document.querySelector('#pickPart').click()
  const box=canvas.getBoundingClientRect()
  canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:box.left+box.width/2,clientY:box.top+box.height/2}))
  await new Promise(r=>setTimeout(r,200))
  check(document.querySelector('#calloutPart').value==='Bracket','Pick on preview chose '+document.querySelector('#calloutPart').value)
  return 'ok'
}"""

HIDDEN_OBJ = """# coaxial cubes
o Front cube
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 4 3 7 8
f 1 4 8 5
f 2 6 7 3
o Back cube
v -1 -1 -3
v 1 -1 -3
v 1 1 -3
v -1 1 -3
v -1 -1 -5
v 1 -1 -5
v 1 1 -5
v -1 1 -5
f 9 10 11 12
f 13 16 15 14
f 9 13 14 10
f 12 11 15 16
f 9 12 16 13
f 10 14 15 11
"""

HIDDEN_UI = r"""async obj => {
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const api=window.takeone
  await api.ready
  await api.loadProject(await api.blankProject())
  const imported=await api.importFile({data:new TextEncoder().encode(obj).buffer,name:'hidden.obj'})
  await api.updateClip(imported.clipId,{orbit:0,tilt:0,speed:0})
  const canvas=document.querySelector('#screen')
  const g=canvas.getContext('2d',{willReadFrequently:true})
  const lit=()=>{
    const pix=g.getImageData(0,0,canvas.width,canvas.height).data
    let n=0
    for(let i=0;i<pix.length;i+=4)if(pix[i]>140&&pix[i+1]>140&&pix[i+2]>140)n++
    return n
  }
  const before=lit()
  const call=await api.addCallout(imported.clipId,{part:'Back cube',text:'Back',time:0,duration:2})
  document.querySelector('.clip[data-id="'+call.clipId+'"]').click()
  await new Promise(r=>setTimeout(r,300))
  const note=document.querySelector('#anchorStatus')
  check(note&&!note.hidden,'Hidden-anchor status missing')
  check(note.textContent==='anchor hidden behind the model at this angle','Wrong hidden status '+note.textContent)
  check(lit()>before+15,'Hidden callout vanished from the preview, lit pixels '+lit()+' vs '+before)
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
        ui = browser.new_page(viewport={'width': 1440, 'height': 900})
        ui.on('pageerror', lambda e: errors.append(e))
        ui.goto(f'http://127.0.0.1:{server.server_port}/')
        ui.wait_for_selector('body[data-ready=true]')
        ui.wait_for_function('window.takeone && window.takeone.ready')
        print('part callouts ui', ui.evaluate(UI, UI_OBJ))
        print('part callouts hidden', ui.evaluate(HIDDEN_UI, HIDDEN_OBJ))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
