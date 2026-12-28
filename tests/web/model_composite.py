"""Model clips composite independently of a full-frame backdrop, and
multiline text keeps a gap between line backgrounds.

CHROMIUM=/path/to/browser python3 tests/web/model_composite.py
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
  const M=await import('./media.js'),E=await import('./edit.js')
  const png=await (async()=>{
    const c=document.createElement('canvas');c.width=64;c.height=64
    const g=c.getContext('2d');g.fillStyle='#00c853';g.fillRect(0,0,64,64)
    const blob=await new Promise(r=>c.toBlob(r,'image/png'))
    return blob
  })()
  const plate=await M.ingest(png,'plate.png')
  const mesh= (await import('./model.js')).parseOBJ('v -1 0 1\nv -1 0 -1\nv 1 0 -1\nv 1 0 1\nv 0 1.7 0\nf 1 2 3 4\nf -5 -4 -1\nf 2 3 5\nf 3 4 5\nf 4 1 5')
  const asset={id:'mesh',kind:'model',mesh,name:'pyramid.obj',len:180}
  M.media.set(asset.id,asset)
  const canvas=document.createElement('canvas')
  canvas.width=320;canvas.height=180
  const g=canvas.getContext('2d',{willReadFrequently:true})
  const sample=(x,y)=>Array.from(g.getImageData(x,y,1,1).data)
  const green=p=>p[1]>160&&p[0]<60&&p[2]<90&&p[1]>p[0]+80

  const p=E.project(false)
  p.tracks[2].clips=[E.make('image','plate',0,30,{src:plate.id,fit:'cover'})]
  const model=E.make('model','pyramid',0,30,{src:asset.id,scale:.45,x:28,y:10,speed:0,orbit:0,tilt:12,backdrop:'none'})
  p.tracks[1].clips=[model]
  await M.prepare(p,0)
  M.draw(g,p,0)
  check(green(sample(8,8)),'Lower track hidden at the corner '+sample(8,8))
  check(green(sample(8,170)),'Lower track hidden at the opposite corner '+sample(8,170))
  let covered=0
  const pixels=g.getImageData(0,0,320,180).data
  for(let i=0;i<pixels.length;i+=4)if(!green([pixels[i],pixels[i+1],pixels[i+2]]))covered++
  check(covered>200,'Moved model missing '+covered)

  const before=g.getImageData(0,0,320,180).data.slice()
  model.x=-30;model.y=-12;model.scale=.7
  M.draw(g,p,0)
  check(green(sample(8,8))&&green(sample(310,8)),'Moving the model moved the background')
  let changed=0
  const after=g.getImageData(0,0,320,180).data
  for(let i=0;i<after.length;i+=4)if(after[i]!==before[i]||after[i+1]!==before[i+1]||after[i+2]!==before[i+2])changed++
  check(changed>200,'Model transform did not move the model')

  // Material colors stay on the model when the backdrop is transparent.
  const Model=await import('./model.js'),GLTF=await import('./gltf.js')
  const blue=await (async()=>{
    const c=document.createElement('canvas');c.width=64;c.height=64
    const g2=c.getContext('2d');g2.fillStyle='#1565c0';g2.fillRect(0,0,64,64)
    return new Promise(r=>c.toBlob(r,'image/png'))
  })()
  const bluePlate=await M.ingest(blue,'blue.png')
  p.tracks[2].clips=[E.make('image','blue',0,30,{src:bluePlate.id,fit:'cover'})]
  const colored=Model.parseOBJ('v -1 0 1\nv -1 0 -1\nv 1 0 -1\nv 1 0 1\nv 0 1.7 0\nusemtl leaf\nf 1 2 3 4\nf -5 -4 -1\nf 2 3 5\nf 3 4 5\nf 4 1 5',Model.parseMTL('newmtl leaf\nKd 0.1 0.85 0.2\n'))
  check(colored.materials,'Colored mesh missing materials')
  M.media.set('colored',{id:'colored',kind:'model',mesh:colored,name:'green.obj',len:180})
  const bluePx=p=>{const s=sample(p[0],p[1]);return s[2]>140&&s[0]<80}
  const countGreen=()=>{
    const data=g.getImageData(0,0,320,180).data
    let n=0
    for(let i=0;i<data.length;i+=4)if(data[i+1]>data[i]+30&&data[i+1]>data[i+2]+20)n++
    return n
  }
  p.tracks[1].clips=[E.make('model','green',0,30,{src:'colored',scale:.55,x:18,y:6,speed:0,orbit:20,tilt:10,backdrop:'none'})]
  M.draw(g,p,0)
  check(bluePx([8,8]),'Colored model covered the lower track '+sample(8,8))
  check(countGreen()>80,'MTL color missing on a transparent model '+countGreen())

  const positions=new Float32Array([-1,-1,-1,1,-1,-1,1,1,-1,-1,1,-1,-1,-1,1,1,-1,1,1,1,1,-1,1,1])
  const indices=new Uint16Array([0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,2,6,7,2,7,3,0,3,7,0,7,4,1,5,6,1,6,2])
  const bin=new Uint8Array(positions.byteLength+indices.byteLength)
  bin.set(new Uint8Array(positions.buffer),0);bin.set(new Uint8Array(indices.buffer),positions.byteLength)
  const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{name:'Block',mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[0.1,0.85,0.2,1],metallicFactor:0,roughnessFactor:0.5}}],
    accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',max:[1,1,1],min:[-1,-1,-1]},
      {bufferView:1,componentType:5123,count:36,type:'SCALAR'}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength},
      {buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength}],
    buffers:[{byteLength:bin.byteLength}]}
  const enc=new TextEncoder(),jsonBytes=enc.encode(JSON.stringify(json))
  const jsonPad=(4-jsonBytes.length%4)%4,binPad=(4-bin.byteLength%4)%4
  const total=12+8+jsonBytes.length+jsonPad+8+bin.byteLength+binPad
  const glb=new ArrayBuffer(total),view=new DataView(glb),out=new Uint8Array(glb)
  view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,total,true)
  view.setUint32(12,jsonBytes.length+jsonPad,true);view.setUint32(16,0x4e4f534a,true)
  out.set(jsonBytes,20);out.fill(0x20,20+jsonBytes.length,20+jsonBytes.length+jsonPad)
  const binAt=20+jsonBytes.length+jsonPad
  view.setUint32(binAt,bin.byteLength+binPad,true);view.setUint32(binAt+4,0x004e4942,true)
  out.set(bin,binAt+8)
  const imported=await GLTF.loadGLTF(glb)
  M.media.set('glb',{id:'glb',kind:'model',mesh:imported,name:'block.glb',len:180})
  p.tracks[1].clips=[E.make('model','block',0,30,{src:'glb',scale:.5,x:-16,y:4,speed:0,orbit:24,tilt:12,backdrop:'none'})]
  M.draw(g,p,0)
  check(bluePx([8,8]),'GLB model covered the lower track '+sample(8,8))
  check(countGreen()>40,'GLB color missing on a transparent model '+countGreen())
  p.tracks[2].clips=[E.make('image','plate',0,30,{src:plate.id,fit:'cover'})]

  const legacy=E.make('model','legacy',0,30,{src:asset.id,scale:.5,x:20,speed:0})
  delete legacy.backdrop
  p.tracks[1].clips=[legacy]
  M.draw(g,p,0)
  check(!green(sample(8,8)),'Legacy clip lost its studio backdrop '+sample(8,8))

  const studio=E.make('model','studio',0,30,{src:asset.id,scale:.5,x:24,y:8,speed:0,backdrop:'studio'})
  p.tracks[1].clips=[studio]
  M.draw(g,p,0)
  check(!green(sample(8,8))&&!green(sample(310,170)),'Studio backdrop followed the model transform '+sample(8,8))

  p.tracks[1].clips=[]
  p.tracks[0].clips=[E.make('text','Meet SO-101\nyour first robot arm',0,30,{size:64,y:-20,highlight:'',color:'#ff594d'})]
  const boxes=[]
  const round=g.roundRect.bind(g)
  g.roundRect=(x,y,w,h,...r)=>{const t=g.getTransform();boxes.push({y:t.f+y,h});return round(x,y,w,h,...r)}
  for(const tall of [false,true]){
    boxes.length=0
    canvas.width=tall?180:320;canvas.height=tall?320:180
    M.draw(g,p,0)
    check(boxes.length===2,'Expected two line boxes in '+(tall?'9:16':'16:9')+' '+boxes.length)
    const gap=boxes[1].y-boxes[0].y-boxes[0].h
    check(gap>=2,'Line backgrounds touch in '+(tall?'9:16':'16:9')+' gap '+gap)
  }
  g.roundRect=round
  M.clearMedia()
  return {composite:'ok',legacy:'studio',text:'separated'}
}"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def run():
    handler = partial(Quiet, directory=ROOT)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                    args=['--disable-dev-shm-usage', '--disable-gpu',
                                          '--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(e))
        page.goto(f'http://127.0.0.1:{server.server_port}/media.js')
        print(page.evaluate(TEST))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
