"""Import STEP assemblies through the studio media pipeline.

CHROMIUM=/path/to/browser python3 tests/web/step_import.py
Set STEP_FILE=/path/to/large.step to also time a real assembly, and STEP_PARTS
to a JSON list of {name, center} in Y-up millimetres to compare part placement.
A name may match the part or one of its assembly parents.
Downloads the pinned occt-import-js engine from jsDelivr on first use.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2] / 'docs' / 'studio'
FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'bracket.step'
TEST = r"""async ()=>{
  const M=await import('./media.js')
  const E=await import('./edit.js')
  const {project,make,modelDefaults}=E
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const file=async(url,name)=>new File([await (await fetch(url)).blob()],name)
  const stages=[]
  const step=await file('/__fixture.step','bracket.step')
  const a=await M.ingest(step,step.name,0,undefined,undefined,undefined,(m,share)=>stages.push(m))
  check(a.kind==='model'&&a.mesh.format==='step','Not a model asset')
  check(stages.some(s=>s.startsWith('Reading CAD geometry')),'No parse progress '+stages.join('|'))
  const parts=a.mesh.parts
  check(JSON.stringify(parts.map(p=>p.name))==='["Base plate","Post","Screw","Screw"]','Part names '+parts.map(p=>p.name))
  check(JSON.stringify(parts.map(p=>p.id))==='["Test bracket#1/Base plate#1/mesh0","Test bracket#1/Post#1/mesh0","Test bracket#1/Screw#1/mesh0","Test bracket#1/Screw#2/mesh0"]','Part ids '+parts.map(p=>p.id))
  check(parts.every(p=>p.path[0]==='Test bracket'),'Assembly path')
  check(JSON.stringify(parts[0].color)==='[0.2,0.4,0.8]'&&JSON.stringify(parts[1].color)==='[0.85,0.2,0.15]','Part colours '+JSON.stringify(parts.map(p=>p.color)))
  check(parts.every((p,i)=>p.start===(i?parts[i-1].end:0)&&p.end>p.start&&p.end%3===0)&&parts.at(-1).end===a.mesh.indices.length&&a.mesh.vertices.length===a.mesh.normals.length,'Part ranges '+JSON.stringify(parts.map(p=>[p.start,p.end])))
  check(parts[2].min[0]<-20&&parts[3].min[0]>15&&parts[1].max[1]>52&&parts[0].max[1]<7,'Part bounds '+JSON.stringify(parts.map(p=>[p.min,p.max])))
  const t=performance.now()
  const again=await M.ingest(step)
  check(again.mesh.parts===a.mesh.parts&&performance.now()-t<1500,'Session cache missed')

  const errors=[]
  for(const [text,name] of [['hello','bad.step'],['ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#1=FOO(;\nENDSEC;\nEND-ISO-10303-21;\n','broken.stp']]){
    try{await M.ingest(new File([text],name));errors.push('accepted '+name)}
    catch(e){errors.push(e.message)}
  }
  check(/not a STEP file/.test(errors[0]),'Bad header: '+errors[0])
  check(!/accepted/.test(errors[1]),'Broken STEP accepted')

  const c=document.createElement('canvas');c.width=960;c.height=540
  const g=c.getContext('2d',{willReadFrequently:true})
  const p=project(false)
  p.tracks[1].clips=[make('model','bracket',0,90,{src:a.id,...modelDefaults,speed:0,orbit:-30,tilt:30})]
  p.tracks[2].clips=[]
  await M.prepare(p,0);M.draw(g,p,0)
  const px=g.getImageData(0,0,960,540).data
  let blue=0,red=0
  for(let i=0;i<px.length;i+=4){
    if(px[i+2]-px[i]>40)blue++
    if(px[i]-px[i+2]>60)red++
  }
  check(blue>1800&&red>180,'Part colours not rendered '+blue+' '+red)

  // Callouts read only mesh.parts [{name,start,end}]. A repeated name is one callout part.
  await (await import('./motion.js')).openMotion()
  const R=await import('./model.js')
  check(JSON.stringify(R.modelParts({mesh:a.mesh}))==='["Base plate","Post","Screw"]','Callout parts '+R.modelParts({mesh:a.mesh}))
  const view={mesh:a.mesh,orbit:-30,tilt:30,zoom:1,speed:0}
  const post=R.locatePart(960,540,0,view,'Post')
  check(post&&post.visible>.5,'Post anchor '+JSON.stringify(post))
  check(R.pickPart(960,540,0,view,post.x,post.y)?.name==='Post','Pick the post '+JSON.stringify(R.pickPart(960,540,0,view,post.x,post.y)))
  // A callout anchored to the post follows it through an orbit.
  const callout=E.make('text','Post',0,90,{color:'#00ff00',size:38,motion:{kind:'arrow',span:90,part:'Post',targetX:.5,targetY:.5,labelX:.2,labelY:-.2,occlude:false}})
  p.tracks[0].clips=[callout]
  const seen=[]
  for(const [orbit,tilt] of [[-30,30],[40,-10]]){
    p.tracks[1].clips[0].orbit=orbit;p.tracks[1].clips[0].tilt=tilt
    const at=R.locatePart(960,540,1,{...view,orbit,tilt},'Post')
    await M.prepare(p,30);M.draw(g,p,30)
    const d=g.getImageData(Math.round(at.x)-6,Math.round(at.y)-6,13,13).data
    let green=false
    for(let i=0;i<d.length;i+=4)if(d[i+1]>200&&d[i]<120&&d[i+2]<120)green=true
    check(green,'Callout dot missing at orbit '+orbit+' '+JSON.stringify(at))
    // The post stands on the model's axis, so compare with the base plate anchor.
    const plate=R.locatePart(960,540,1,{...view,orbit,tilt},'Base plate')
    seen.push([at.x,at.y,plate.x,plate.y])
  }
  check(seen.every(([x,y,px,py])=>Math.hypot(x-px,y-py)>20),'Post and plate anchors coincide '+JSON.stringify(seen))
  check(Math.hypot(seen[0][2]-seen[1][2],seen[0][3]-seen[1][3])>10,'Anchors did not follow the orbit '+JSON.stringify(seen))
  p.tracks[0].clips=[];p.tracks[1].clips[0].orbit=-30;p.tracks[1].clips[0].tilt=30

  await M.save(p)
  M.clearMedia()
  const r=performance.now()
  const restored=await M.restore()
  check(restored&&[...M.media.values()].some(x=>x.mesh?.parts?.length===4&&x.mesh.parts[1].name==='Post'),'Restore lost the STEP model')
  const result={parts:parts.length,triangles:a.mesh.indices.length/3,restoreMs:Math.round(performance.now()-r),errors}
  if(window.LARGE){
    const big=await file('/__large.step','large.step'),s=performance.now()
    const b=await M.ingest(big,big.name,0,undefined,undefined,undefined,()=>{})
    result.large={ms:Math.round(performance.now()-s),parts:b.mesh.parts.length,triangles:b.mesh.indices.length/3,
      colored:b.mesh.parts.filter(p=>p.color).length,unique:new Set(b.mesh.parts.map(p=>p.id)).size}
    check(result.large.unique===result.large.parts,'Duplicate part ids')
    if(window.EXPECTED){
      const far=window.EXPECTED.filter((e,i)=>{
        const q=b.mesh.parts[i],c=q&&q.min.map((x,k)=>(x+q.max[k])/2)
        return !q||q.name!==e.name&&!q.path.includes(e.name)||c.some((x,k)=>Math.abs(x-e.center[k])>.5)
      })
      result.large.placement=far.length?far.length+' parts differ':'all '+window.EXPECTED.length+' names and centres match'
      check(!far.length,'Part placement '+JSON.stringify(far.slice(0,3)))
    }
  }
  M.clearMedia()
  return result
}"""


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=ROOT)
    large = os.getenv('STEP_FILE')
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                    args=['--disable-dev-shm-usage', '--disable-gpu'])
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(e))
        page.route('**/__fixture.step', lambda r: r.fulfill(path=FIXTURE))
        if large:
            page.route('**/__large.step', lambda r: r.fulfill(path=large))
        page.goto(f'http://127.0.0.1:{server.server_port}/media.js')
        if large:
            page.evaluate('window.LARGE=true')
        if os.getenv('STEP_PARTS'):
            parts = json.loads(Path(os.getenv('STEP_PARTS')).read_text())
            page.evaluate('p=>window.EXPECTED=p', parts.get('parts', parts))
        page.set_default_timeout(600000)
        print(page.evaluate(TEST))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
