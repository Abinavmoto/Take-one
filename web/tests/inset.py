"""Run CHROMIUM=/path/to/chromium python3 web/tests/inset.py with Playwright and FFmpeg."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
from threading import Thread

from playwright.sync_api import sync_playwright


# Three square stripes. The middle changes from green to yellow at source frame 9.
fixture = subprocess.check_output([
    'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
    "color=lime:s=384x128:r=30:d=1,drawbox=0:0:128:128:red:fill,"
    "drawbox=256:0:128:128:blue:fill,drawbox=128:0:128:128:yellow:fill:enable='gte(n,9)'",
    '-c:v', 'libvpx', '-deadline', 'realtime', '-f', 'webm', 'pipe:1'
])
root = Path(__file__).resolve().parents[2] / 'docs' / 'studio'
handler = partial(SimpleHTTPRequestHandler, directory=root)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    page.goto(f'http://127.0.0.1:{server.server_port}/workbench.css')
    page.set_content('<input type="file"><div id="properties"></div><dialog></dialog>')
    page.locator('input').set_input_files(dict(name='inset.webm', mimeType='video/webm', buffer=fixture))
    movie = page.evaluate("""async()=>{
      const {draw,prepare,ingest}=await import('./media.js')
      const {make,project,split}=await import('./edit.js')
      const {inspect}=await import('./inspector.js')
      const {openMotion}=await import('./motion.js')
      const {render}=await import('./render.js')
      const a=await ingest(document.querySelector('input').files[0],'inset.webm',1)
      const p=project(false),c=make('video','Camera',1,6,{src:a.id,off:6,max:a.len,inset:'right'})
      p.tracks[1].clips.push(c)
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
      canvas.width=640;canvas.height=360
      const preview=async f=>{await prepare(p,f);draw(ctx,p,f)}
      function check(canvas,x,y,expected,what){
        const [r,g,b]=canvas.getContext('2d').getImageData(x,y,1,1).data
        const color=4*(r>120)+2*(g>120)+(b>120)
        if(color!==expected)throw Error(what+' at '+[x,y]+': '+[r,g,b])
      }
      const modal=document.querySelector('dialog')
      const api={p,selected:c,f:1,esc:v=>v,pause(){},snapshot(){},redraw(){},timeline(){},
        modal,close:()=>modal.close(),commit:fn=>fn(),title:(_,html)=>{modal.innerHTML=html;modal.showModal()}}
      inspect(api)
      const fit=document.querySelector('[data-prop=fit]')
      if(fit.value!=='cover')throw Error('Legacy camera default')
      await preview(1)
      check(canvas,541,233,2,'Centered fill')
      fit.value='contain';fit.dispatchEvent(new Event('input'))
      await preview(1)
      check(canvas,541,233,0,'Letterbox')
      check(canvas,475,281,4,'Fit left')
      check(canvas,606,281,1,'Fit right')
      c.fit='cover';c.focus=[.9,.5];c.inset='left'
      canvas.width=360;canvas.height=640
      await preview(1)
      check(canvas,88,474,1,'Vertical left camera, static focus')
      check(canvas,180,474,0,'Inset clipping')
      canvas.width=640;canvas.height=360
      c.inset='right';c.focus=[.1,.5]
      const point=(at,x,confidence=1)=>({at,x,y:.5,confidence})
      c.tracking={zoom:1.5,cuts:[],path:[point(6,.1),point(8,.9),point(9,.5),point(10,.5,0),point(11,.5)]}
      split(p,c.id,4)
      const expected=[0,4,2,1,6,4,6] // gap, left, interpolated, right, center, fallback, center
      for(const [f,color] of expected.entries()){
        await preview(f)
        check(canvas,541,281,color,'Preview frame '+f)
        if(f===2)check(canvas,472,281,2,'Follow zoom')
      }
      const result=await render(p,{short:360,mode:'balanced',onFrame:(frame,f)=>{
        check(frame,541,281,expected[f],'Export frame '+f)
      }})
      if(result.sequentialFrames!==6)throw Error('WebCodecs path was not exercised')
      await openMotion()
      p.tracks[0].clips.push(make('text','Target',0,7,{off:30,motion:{kind:'arrow',track:true,span:60}}))
      for(const clip of p.tracks[1].clips)Object.assign(clip,{x:-5,y:5,scale:.8})
      await preview(2)
      check(canvas,465,279,7,'Callout follows the transformed camera')
      await preview(5)
      check(canvas,465,279,4,'Hide the callout on a lost target')
      delete c.fit
      delete c.tracking
      inspect(api)
      window.camera=c
      return Array.from(new Uint8Array(await result.blob.arrayBuffer()))
    }""")
    page.locator('#trackAction').click()
    page.locator('[data-start]').click()
    page.locator('[data-clear]').wait_for()
    page.locator('[data-start]').click()
    page.locator('[data-clear]').click()
    assert page.evaluate('!camera.tracking && camera.fit===undefined')
    browser.close()
    server.shutdown()

pixels = subprocess.check_output([
    'ffmpeg', '-v', 'error', '-i', 'pipe:0', '-vf', 'format=rgb24,crop=1:1:541:281',
    '-f', 'rawvideo', 'pipe:1'
], input=bytes(movie))
colors = [4*(r > 120) + 2*(g > 120) + (b > 120) for r, g, b in zip(pixels[::3], pixels[1::3], pixels[2::3])]
assert colors == [0, 4, 2, 1, 6, 4, 6], colors
print('Inset framing, source-time tracking, preview, callouts and decoded Blood export passed.')
