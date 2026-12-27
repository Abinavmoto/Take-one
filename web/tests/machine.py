"""Full local 1080p production benchmark. Run from repository root.

CHROMIUM=/path/to/chromium python3 web/tests/machine.py /tmp/output compact 60 /path/to/adding.webm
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
out=dest/f'Barrett-{mode}-{length}s.mp4'
src=Path(sys.argv[4]).resolve()
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
n=length*30
indices=sorted(set([0,n//10,n//3,n//2,4*n//5,n-1]))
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
    page.evaluate("document.body.innerHTML='<input type=file>'")
    page.locator('input').set_input_files(src)
    with page.expect_download(timeout=7200000) as job:
        stats=page.evaluate(r"""async ([mode,length,capture])=>{
          const {render}=await import('./render.js')
          const {ingest}=await import('./media.js')
          const {project,make,lane}=await import('./edit.js')
          const {trackSource}=await import('./tracking.js')
          const {openMotion}=await import('./motion.js')
          await openMotion()
          const t=performance.now()
          const a=await ingest(document.querySelector('input').files[0])
          if(!a.audio||a.video.videoWidth!==1920||a.video.videoHeight!==1080)throw Error('Expected a real full HD source with audio')
          const start=120*30,len=length*30
          const ready=performance.now()
          console.log('Source loaded',a.len,'frames',a.audio.duration,'s')
          let previous=''
          const tracking=await trackSource(a,{start,len,seed:{x:.536,y:.253,w:.185,h:.234},
            progress:m=>{if(previous!==m&&m.endsWith('0%'))console.log(m);previous=m}})
          const tracked=performance.now()
          const reliable=tracking.path.filter(s=>s.confidence>=.2)
          const distance=reliable.map(s=>Math.hypot((s.x-.536)*1920,(s.y-.253)*1080)).sort((a,b)=>a-b)
          const timings={medianDisplacementPx:distance[Math.floor(distance.length/2)],maxDisplacementPx:distance.at(-1),loadMs:ready-t,trackingMs:tracked-ready,samples:tracking.path.length,
            confident:tracking.path.filter(s=>s.confidence>=.2).length,shots:tracking.cuts,tracker:tracking.backend}
          console.log(JSON.stringify(timings))
          const p=project(false)
          p.tracks[2].clips.push(make('video','Adding machine',0,len,{src:a.id,off:start,max:a.len,fit:'cover',tracking:{...tracking,zoom:1.08}}))
          const graphic=(name,start,duration,motion,extra={})=>make('text',name,start,duration,{size:65,color:'#ff594d',motion:{...motion,span:duration},...extra})
          if(len>360)p.tracks[0].clips.push(
            graphic('The Barrett adding machine',0,116,{kind:'title'},{y:30,highlight:'Barrett'}),
            graphic('Keypad',136,184,{kind:'arrow',track:true,targetX:.536,targetY:.253}))
          if(len>510)p.tracks[0].clips.push(make('text','Footage · Jaap Scherphuis · CC BY 3.0\nExcerpt, tracking and graphics · Take One',len-142,142,{size:40,y:32,fade:12}))
          const dir=await navigator.storage.getDirectory()
          const file=await dir.getFileHandle('test.mp4',{create:true})
          window.refs=[]
          const options={mode,file,onFrame:(canvas,i)=>{
            if(capture.includes(i))window.refs.push(canvas.toDataURL())
          },progress:m=>{
            if(m.processed===1||m.processed%150===0)console.log(m.processed+' / '+m.frames+' at '+(m.elapsed/1000).toFixed(2)+' s, '+(m.size/1e6).toFixed(2)+' MB ')
          }}
          const result=await render(p,options)
          const aout=document.createElement('a')
          aout.href=URL.createObjectURL(await file.getFile());aout.download='movie.mp4';aout.click()
          return {...result,...timings,fps:length*30000/result.elapsed}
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
# Check both early and late audio against the independently decoded original.
ref=np.frombuffer(subprocess.check_output(['ffmpeg','-nostdin','-v','error','-ss','120','-i',str(src),'-t',str(length),'-ar','48000','-ac','2','-f','s16le','-']),dtype='<i2').reshape(-1,2)
assert abs(len(pcm)-len(ref))<1600
lags=[]
for start in sorted({4800,len(ref)//2,len(ref)-24000}):
    a0=ref[start:start+14400,0].astype(float)
    b0=pcm[start-1600:start+1600+len(a0),0].astype(float)
    corr=np.correlate(b0,a0,'valid')
    lag=int(corr.argmax())-1600
    segment=b0[lag+1600:lag+1600+len(a0)]
    assert np.corrcoef(segment,a0)[0,1]>.85
    lags.append(lag)
stats.update({'reference_frames':indices,'rgb_psnr_db':psnr,'audio_offset_samples':lags,'audio_frames':len(pcm)})
print(json.dumps(stats),flush=True)
out.with_suffix('.json').write_text(json.dumps(stats,indent=2))
assert min(psnr)>20 and max(map(abs,lags))<1600
print('PASS',out,flush=True)
