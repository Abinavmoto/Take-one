"""OBJ+MTL colors, GLB import, part names and accent fallback.

CHROMIUM=/path/to/browser python3 tests/web/model_materials.py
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
  const M=await import('./model.js'),G=await import('./gltf.js'),D=await import('./media.js'),E=await import('./edit.js')
  const cube=(x,y,z,s,base)=>{
    const v=[],f=[]
    for(const a of [-s,s])for(const b of [-s,s])for(const c of [-s,s])v.push(`v ${x+a} ${y+b} ${z+c}`)
    for(const q of [[1,2,4,3],[5,7,8,6],[1,5,6,2],[3,4,8,7],[1,3,7,5],[2,6,8,4]])f.push('f '+q.map(i=>i+base).join(' '))
    return [v,f]
  }
  const [v1,f1]=cube(0,0,10,4,0),[v2,f2]=cube(0,0,-10,4,8)
  const obj=['mtllib cubes.mtl',...v1,...v2,'o Front cube','usemtl red',...f1,'o Back cube','usemtl green',...f2].join('\n')
  const mtl='newmtl red\nKd 0.9 0.1 0.1\nnewmtl green\nKd 0.1 0.8 0.2\nPm 0.4\n'
  const library=M.parseMTL(mtl)
  check(library.get('red')[0]===0.9&&library.get('green')[1]===0.8,'MTL Kd')
  const plain=M.parseOBJ(obj)
  check(!plain.materials,'OBJ without MTL should stay uncolored')
  check(JSON.stringify(plain.parts.map(p=>p.name))==='["Front cube","Back cube"]','OBJ parts without MTL')
  const mesh=M.parseOBJ(obj,library)
  check(mesh.materials.length===mesh.indices.length/3,'One material per triangle')
  check(mesh.materials[0][0]>.8&&mesh.materials.at(-1)[1]>.7,'Per-part Kd '+JSON.stringify([mesh.materials[0],mesh.materials.at(-1)]))
  check(JSON.stringify(M.modelParts({mesh}))==='["Front cube","Back cube"]','Colored OBJ still lists parts')

  const paint=(mesh,extra={})=>{
    const c=document.createElement('canvas');c.width=320;c.height=180
    const g=c.getContext('2d',{willReadFrequently:true})
    M.renderModel(g,320,180,0,{mesh,orbit:70,tilt:12,zoom:1,speed:0,color:'#e64430',...extra},true)
    return g.getImageData(0,0,320,180).data
  }
  const count=(data,pred)=>{let n=0;for(let i=0;i<data.length;i+=4)if(pred(data[i],data[i+1],data[i+2]))n++;return n}
  const red=(r,g,b)=>r>g+40&&r>b+40, green=(r,g,b)=>g>r+30&&g>b+20, accent=(r,g,b)=>r>b+32
  const colored=paint(mesh)
  check(count(colored,red)>80,'Front cube should render red '+count(colored,red))
  const accented=paint(mesh,{paint:'accent'})
  check(count(accented,accent)>80,'Accent fallback should stay red-orange '+count(accented,accent))
  check(count(accented,green)<count(colored,green),'Accent fallback should drop the green part')
  const bare=paint(plain)
  check(count(bare,accent)>80,'OBJ without MTL should use the accent')

  // Two named cubes in a GLB. The back cube is translated, then the root
  // scales by 2, so a correct import keeps them apart after the transform.
  const positions=new Float32Array([
    -1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1
  ])
  const indices=new Uint16Array([0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,2,6,7,2,7,3,0,3,7,0,7,4,1,5,6,1,6,2])
  const bin=new Uint8Array(positions.byteLength+indices.byteLength)
  bin.set(new Uint8Array(positions.buffer),0);bin.set(new Uint8Array(indices.buffer),positions.byteLength)
  const json={
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[2]}],
    nodes:[
      {name:'Front cube',mesh:0,translation:[0,0,2]},
      {name:'Back cube',mesh:1,translation:[0,0,-2]},
      {name:'Pair',children:[0,1],scale:[2,2,2]}
    ],
    meshes:[
      {primitives:[{attributes:{POSITION:0},indices:1,material:0}]},
      {primitives:[{attributes:{POSITION:0},indices:1,material:1}]}
    ],
    materials:[
      {pbrMetallicRoughness:{baseColorFactor:[0.8,0.05,0.05,1],metallicFactor:0,roughnessFactor:0.6}},
      {pbrMetallicRoughness:{baseColorFactor:[0.05,0.7,0.1,1],metallicFactor:0.2,roughnessFactor:0.4}}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:8,type:'VEC3',max:[1,1,1],min:[-1,-1,-1]},
      {bufferView:1,componentType:5123,count:36,type:'SCALAR'}
    ],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:positions.byteLength},
      {buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength}
    ],
    buffers:[{byteLength:bin.byteLength}]
  }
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
  const imported=await G.loadGLTF(glb)
  check(JSON.stringify(imported.parts.map(p=>p.name))==='["Back cube","Front cube"]'||
    JSON.stringify(imported.parts.map(p=>p.name))==='["Front cube","Back cube"]','GLB part names '+JSON.stringify(imported.parts))
  check(imported.materials[0][0]>imported.materials[0][1],'GLB baseColorFactor became a display color')
  const xs=imported.vertices.filter((_,i)=>i%3===2)
  check(Math.max(...xs)-Math.min(...xs)>6,'Node transforms should separate the cubes '+[Math.min(...xs),Math.max(...xs)])
  const glbPaint=paint(imported)
  check(count(glbPaint,red)>40,'GLB front cube should render red '+count(glbPaint,red))
  const view0={mesh:imported,orbit:0,tilt:0,zoom:1,speed:0}
  check(M.locatePart(320,180,0,view0,'Front cube').visible>.5,'GLB front part visible')
  check(M.pickPart(320,180,0,view0,160,90)?.name,'GLB pick returns a named part')

  const asset=await D.ingest(new Blob([obj]),'cubes.obj',0,undefined,undefined,[{name:'cubes.mtl',text:mtl}])
  check(asset.mesh.materials&&asset.mtl?.text===mtl,'OBJ import keeps the companion MTL')
  const glbAsset=await D.ingest(new Blob([glb]),'pair.glb')
  check(glbAsset.mesh.parts.length===2&&glbAsset.mesh.materials,'GLB import')
  let failed=''
  try{await D.ingest(new Blob(['x']),'pair.fbx')}catch(e){failed=e.message}
  check(/GLB/.test(failed),'Unknown files should mention GLB: '+failed)

  await D.save(E.project(false))
  const restored=await D.restore()
  const again=[...D.media.values()].find(a=>a.name==='cubes.obj')
  check(again?.mesh.materials&&again.mtl?.text===mtl,'Reload keeps MTL colors')
  const againGlb=[...D.media.values()].find(a=>a.name==='pair.glb')
  check(againGlb?.mesh.parts.length===2,'Reload keeps GLB parts')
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
        print('model materials', page.evaluate(TEST))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
