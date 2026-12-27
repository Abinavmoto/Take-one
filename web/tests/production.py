"""Render with browser APIs and independently decode outside Take One.
Run in the repository root with CHROMIUM set to
the executable location and pass an output directory for private QA movies.
"""
from pathlib import Path
import os,sys,base64,subprocess,json,math
from playwright.sync_api import sync_playwright
import numpy as np
from PIL import Image
from io import BytesIO

from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
URL=f'http://127.0.0.1:{server.server_port}/docs/studio/'
out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
def run(*args):
    return subprocess.check_output(args)
def check(file,n,w,h,ref,has_audio):
    data=json.loads(run('ffprobe','-v','error','-show_streams','-of','json',str(file)))['streams']
    vid=data[0]
    assert vid['codec_name']=='h264' and int(vid['nb_frames'])==n
    assert (vid['width'],vid['height'])==(w,h) and vid['avg_frame_rate']=='30/1'
    assert abs(float(vid['duration'])-n/30)<0.00001
    if has_audio:
        a=data[1]
        assert a['codec_name'] in ['alac','aac'] and a['channels']==2
        assert abs(float(a['duration'])-n/30)<0.025
    run('ffmpeg','-nostdin','-v','error','-xerror','-i',str(file),'-map','0','-f','null','-')
    rgb=run('ffmpeg','-v','error','-i',str(file),'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-')
    expected=np.array(Image.open(BytesIO(base64.b64decode(ref.split(',')[1]))))[:,:,:3]
    actual=np.frombuffer(rgb,dtype=np.uint8).reshape((h,w,3))
    psnr=10*math.log10(255**2/np.mean(np.square(expected.astype(np.float32)-actual)))
    print('decoded',n,'frames, first frame RGB PSNR',round(psnr,2),'dB',flush=True)
    assert psnr>25

def test(page,variant,frames,mode):
    vertical=variant=='vertical'
    file=out/('Take-One-'+variant+'-'+mode+'.mp4')
    print('render',file,frames,flush=True)
    with page.expect_download(timeout=1200000) as pending:
        stats=page.evaluate("""async ([vertical,frames,mode,tone])=>{
          const {project,cutRanges,make}=await import('./edit.js')
          const {media}=await import('./media.js')
          const {render}=await import('./render.js')
          const p=project()
          p.tall=vertical
          cutRanges(p,[[0,frames]])
          if(tone){
            const a=new AudioBuffer({length:frames*1600,sampleRate:48000,numberOfChannels:1})
            const data=a.getChannelData(0)
            for(let i=0;i<data.length;i++)data[i]=0.1*Math.sin(i*.032)
            media.set('test',{audio:a})
            p.tracks[3].clips.push(make('audio','test tone',0,frames,{src:'test'}))
          }
          const options={mode,onFrame:(canvas,i)=>{if(i===0)window.ref=canvas.toDataURL()},
             progress:m=>{if(m.processed%30===0)console.log(m.processed+' frames at '+(m.elapsed/1000).toFixed(1)+' s')}}
          const {blob,...result}=await render(p,options)
          const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='test.mp4';a.click()
          return result
        }""",[vertical,frames,mode,variant=='tone'])
    pending.value.save_as(file)
    print(json.dumps(stats),flush=True)
    assert stats['bytes']==file.stat().st_size
    check(file,frames,1080 if vertical else 1920,1920 if vertical else 1080,page.evaluate('ref'),variant=='tone')
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    print('Chromium',browser.version,flush=True)
    page=browser.new_page()
    page.on('console',lambda msg:print(msg.text[:140],flush=True))
    page.on('pageerror',lambda exc:print('Page error',exc,flush=True))
    # A static same-origin page leaves the renderer as the sole active workload.
    page.goto(URL+'workbench.css')
    for args in sys.argv[2:] or ['wide/90/blood','vertical/60/blood','tone/30/blood']:
        variant,frames,mode=args.split('/')
        test(page,variant,int(frames),mode)
    browser.close()
