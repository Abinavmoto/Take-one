"""Full local 1080p production benchmark. Run from repository root.

CHROMIUM=/path/to/chromium python3 web/tests/minute.py /tmp/output compact
Use balanced, compact or blood. The exact Blood mode can use multiple GB.
"""
import base64,io,json,math,os,subprocess,sys
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import numpy as np
from PIL import Image

dest=Path(sys.argv[1]);dest.mkdir(exist_ok=True,parents=True)
mode=sys.argv[2]
assert mode in ('blood','balanced','compact')
length=int(sys.argv[3]) if len(sys.argv)>3 else 60
assert length in range(1,61)
out=dest/f'Drive-gear-{mode}-{length}s.mp4'
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
n=length*30
indices=sorted(set([0,n//3,n//2,n-1]))
with sync_playwright() as pw:
    args=['--disable-dev-shm-usage','--no-sandbox']
    if os.environ.get('USE_GPU')!='1':args+=['--disable-gpu']
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=args,headless=True)
    page=browser.new_page()
    page.set_default_timeout(180000)
    page.on('console',lambda msg:print(msg.text[:240],flush=True))
    page.on('pageerror',lambda e:print(e,flush=True))
    page.goto(url+'workbench.css')
    print('Chromium',browser.version,'encoder',mode,flush=True)
    with page.expect_download(timeout=7200000) as job:
        stats=page.evaluate("""async ([mode,length,capture])=>{
          const {openSolids,meshFor}=await import('./solid.js')
          const {setDesignResolver}=await import('./model.js')
          const {initializeGPU,gpuStatus}=await import('./gpu.js')
          const {benchmarkScene}=await import('./lesson.js')
          const {render}=await import('./render.js')
          await Promise.all([openSolids(),initializeGPU()])
          setDesignResolver(meshFor)
          const {p,audioSources}=benchmarkScene(length)
          const dir=await navigator.storage.getDirectory()
          const file=await dir.getFileHandle('test.mp4',{create:true})
          window.refs=[]
          const options={mode,file,audioSources,onFrame:(canvas,i)=>{
            if(capture.includes(i))window.refs.push(canvas.toDataURL())
          },progress:m=>{
            if(m.processed===1||m.processed%150===0)console.log(m.processed+' / '+m.frames+' at '+(m.elapsed/1000).toFixed(2)+' s, '+(m.size/1e6).toFixed(2)+' MB, '+gpuStatus())
          }}
          const result=await render(p,options)
          const aout=document.createElement('a')
          aout.href=URL.createObjectURL(await file.getFile());aout.download='movie.mp4';aout.click()
          return {...result,backend:gpuStatus(),fps:length*30000/result.elapsed}
        }""",[mode,length,indices])
        print(json.dumps(stats),flush=True)
    job.value.save_as(out)
    references=page.evaluate('window.refs')
    browser.close()
assert out.stat().st_size==stats['bytes']
streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-of','json','-show_streams',str(out)]))['streams']
v,a=streams
assert [v['codec_name'],v['width'],v['height'],int(v['nb_frames']),v['avg_frame_rate']]==['h264',1920,1080,n,'30/1']
assert a['channels']==2 and int(a['sample_rate'])==48000 and abs(float(a['duration'])-length)<.025
assert float(v['duration'])==length
def decode(*args):
    return subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror','-threads','2','-i',str(out),*args,'-'])
# Select after decoding, so damaged frames between samples also fail validation.
sel='select='+'+'.join(r'eq(n\,%d)'%i for i in indices)
raw=decode('-map','0:v','-vf',sel,'-vsync','0','-pix_fmt','rgb24','-f','rawvideo')
frames=np.frombuffer(raw,dtype=np.uint8).reshape(len(indices),1080,1920,3)
psnr=[]
for i,image in enumerate(references):
    expect=np.array(Image.open(io.BytesIO(base64.b64decode(image.split(',')[1]))))[:,:,:3]
    mse=np.mean(np.square(expect.astype('float32')-frames[i]))
    psnr.append(round(10*math.log10(65025/mse),3))
    (dest/f'sample-{mode}-{indices[i]}.png').write_bytes(base64.b64decode(image.split(',')[1]))
pcm=np.frombuffer(decode('-map','0:a','-f','s16le'),dtype='<i2').reshape(-1,2)
peaks=np.flatnonzero(np.abs(pcm[:,0])>350)
starts=peaks[np.r_[True,np.diff(peaks)>2400]]
expected=np.arange(0,length,5)*48000
assert len(starts)==len(expected),starts
err=np.max(np.abs(starts-expected))
stats.update({'reference_frames':indices,'rgb_psnr_db':psnr,'markers_found':len(starts),'sync_error_samples':int(err),'audio_frames':len(pcm)})
print(json.dumps(stats),flush=True)
out.with_suffix('.json').write_text(json.dumps(stats,indent=2))
assert min(psnr)>25 and err<1600
if a['codec_name']=='alac':assert err==0 and len(pcm)==length*48000
print('PASS',out,flush=True)
