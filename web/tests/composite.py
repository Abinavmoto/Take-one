"""Compositing, timing and direct-to-disk validation on disposable local fixtures.
Use from repository root. Pass a temporary output directory as the first argument.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import json,os,sys,subprocess
import numpy as np
from playwright.sync_api import sync_playwright
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
root=Path(sys.argv[1]);root.mkdir(exist_ok=True,parents=True)
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
path=root/'composite-test.mp4'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=b.new_page()
    page.goto(url+'workbench.css',timeout=120000)
    with page.expect_download(timeout=600000) as job:
        result=page.evaluate("""async ()=>{
          const {project,make,split}=await import('./edit.js')
          const {ingest,media}=await import('./media.js')
          const {render}=await import('./render.js')
          const p=project(false)
          // A recorded blue screen and amber inset. The frame index is visible
          // in the strip. Color checks sample well inside each layer.
          async function record(color, name){
            const c=Object.assign(document.createElement('canvas'),{width:640,height:360})
            const ctx=c.getContext('2d')
            const stream=c.captureStream(30)
            const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
            const stop=new Promise(resolve=>rec.onstop=resolve),chunks=[]
            rec.ondataavailable=e=>chunks.push(e.data)
            rec.start()
            for(let i=0;i<32;i++){
              ctx.fillStyle=color;ctx.fillRect(0,0,640,360)
              ctx.fillStyle='#fff';ctx.fillRect(i*12,40,15,23)
              await new Promise(r=>setTimeout(r,36))
            }
            rec.stop();await stop;stream.getTracks().forEach(t=>t.stop())
            return ingest(new Blob(chunks,{type:'video/webm'}),name,1.0)
          }
          const [a,b]=await Promise.all([record('#154adb','Screen'),record('#ff940b','Inset')])
          const img=(a,props)=>make('video',a.name,0,30,{src:a.id,max:a.len,...props})
          p.tracks[2].clips.push(img(a,{}))
          p.tracks[1].clips.push(img(b,{scale:0.25,x:30,y:23}))
          p.tracks[0].clips.push(make('text','Test overlay',0,30,{highlight:'overlay',color:'#ff3311',size:55,y:35}))
          split(p,p.tracks[2].clips[0].id,15)
          for(const [i,s] of [[3,0],[4,15]]){
            const audio=new AudioBuffer({length:24000,sampleRate:48000,numberOfChannels:2})
            audio.getChannelData(i-3).fill(0.125)
            media.set('input'+i,{audio})
            p.tracks[i].clips.push(make('audio','QA channel',s,15,{src:'input'+i,volume:0.5}))
          }
          const dir=await navigator.storage.getDirectory()
          const file=await dir.getFileHandle('output.mp4',{create:true})
          const stats=await render(p,{file})
          if(stats.blob)throw Error('Unexpected memory export')
          const anchor=document.createElement('a')
          anchor.href=URL.createObjectURL(await file.getFile());anchor.download='output.mp4';anchor.click()
          return stats
        }""")
    job.value.save_as(path)
    print(json.dumps(result),flush=True)
    b.close()
assert path.stat().st_size==result['bytes'] and result['frames']==30
def decode(*args):
    return subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror','-i',str(path),*args,'-'])
sound=np.frombuffer(decode('-map','0:a','-f','s16le'),dtype='<i2').reshape(-1,2)
assert sound.shape==(48000,2)
assert (sound[:24000]==[2048,0]).all() and (sound[24000:]==[0,2048]).all()
rgb=decode('-map','0:v','-vf','scale=192:108','-pix_fmt','rgb24','-f','rawvideo')
frames=np.frombuffer(rgb,dtype=np.uint8).reshape(-1,108,192,3)
assert frames.shape[0]==30
assert (frames[:,54,96,2]>160).all() and (frames[:,78,153,0]>190).all()
assert (frames[:,87:98,71:120,0].max(axis=(1,2))>145).all()
print('PASS 30 decoded frames with screen, inset, captions, exact left/right 0.500 s transition and direct file output.')
