"""X-ready export: H.264 + AAC-LC in a faststart MP4, checked outside Take One.

Run from the repository root with CHROMIUM set to a Chrome executable:

    CHROMIUM=/path/to/chrome python web/tests/x_export.py OUT [--audio FILE] [CASE...]

CASE is view/frames/mode[/shim|/alac], e.g. wide/150/compact. The default runs
every encoder with the default AAC-LC audio, ALAC as an explicit opt-in, and
the shim. Every export must be AAC-LC unless ALAC is chosen.
FILE is any voice or music recording FFmpeg can read; without it a synthetic
chord and noise bed is used. White single-frame flashes and clicks share the
same timeline positions, so decoded video and audio give the A/V offset.
The shim case replaces the worker's AudioEncoder with a Blood-backed double
that primes like Apple's encoder (2112 samples), to test the WebCodecs path
where the host has no AAC encoder. Requires Python Playwright, NumPy, FFmpeg.
"""
from pathlib import Path
import os,sys,json,subprocess,struct,base64,argparse
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import numpy as np
from playwright.sync_api import sync_playwright

flashes=lambda frames:[15,frames//2,frames-15]
ROOT=Path(__file__).resolve().parents[2]
class Local(SimpleHTTPRequestHandler):
    def __init__(self,*a,**k):super().__init__(*a,directory=str(ROOT),**k)
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
URL=f'http://127.0.0.1:{server.server_port}/docs/studio/'

SHIM="""
const EXTRA=1088,SPECIFIC=new Uint8Array([0x11,0x90])
async function engine(){
  const {instance}=await WebAssembly.instantiate(await (await fetch(new URL('./blood-aac.wasm',import.meta.url))).arrayBuffer(),{})
  const e=instance.exports;e.__wasm_call_ctors?.();return e
}
class PrimedEncoder{
  constructor({output,error}){this.output=output;this.error=error;this.state='unconfigured';this.encodeQueueSize=0;this.parts=[]}
  static async isConfigSupported(config){return {supported:config.codec==='mp4a.40.2'&&config.sampleRate===48000,config}}
  configure(config){this.state='configured';this.parts=[]}
  encode(data){const a=new Int16Array(data.numberOfFrames*2);data.copyTo(a,{planeIndex:0,format:'s16'});this.parts.push(a)}
  async flush(){
    const total=this.parts.reduce((n,p)=>n+p.length,0)/2+EXTRA,pcm=new Int16Array(Math.ceil(total/1024)*2048)
    let at=EXTRA*2
    for(const p of this.parts){pcm.set(p,at);at+=p.length}
    const e=await engine(),slots=e.aac_slots(),state=e.blood_alloc(slots*4,16)
    e.aac_begin(state,slots,192000)
    const frames=pcm.length/2048+1,input=e.blood_alloc(frames*4096,16),out=e.blood_alloc(frames*1536,16),sizes=e.blood_alloc(frames*4,16)
    new Int16Array(e.memory.buffer,input,frames*2048).set(pcm)
    const bytes=e.aac_encode(state,slots,input,frames*2048,out,frames*1536,sizes,frames)
    const lengths=new Uint32Array(e.memory.buffer,sizes,frames).slice(),data=new Uint8Array(e.memory.buffer,out,bytes).slice()
    let o=0
    lengths.forEach((n,i)=>{
      this.output(new EncodedAudioChunk({type:'key',timestamp:Math.round(i*1024e6/48000),data:data.subarray(o,o+n)}),
        i?undefined:{decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:SPECIFIC}})
      o+=n
    })
    this.parts=[]
  }
  close(){this.state='closed'}
}
self.AudioEncoder=PrimedEncoder
"""

def run(*args):return subprocess.check_output(args)
def boxes(data):
    out,at=[],0
    while at<len(data):
        n,kind=struct.unpack('>I4s',data[at:at+8])
        if n==1:n=struct.unpack('>Q',data[at+8:at+16])[0]
        out.append((kind.decode(),at,n));at+=n
    return out
def edit_list(data,moov):
    i=data.find(b'elst',moov[1],moov[1]+moov[2])
    if i<0:return None
    count,duration,media=struct.unpack('>IIi',data[i+8:i+20])
    return count,duration,media
def bed(path,frames):
    if path:
        raw=run('ffmpeg','-v','error','-i',path,'-t',str(frames/30),'-ac','2','-ar','48000','-f','f32le','-')
        pcm=np.frombuffer(raw,'<f4').reshape(-1,2)
    else:
        t=np.arange(frames*1600)/48000
        tone=sum(.08*np.sin(2*np.pi*f*t) for f in (220,277.18,329.63))
        pcm=np.stack([tone+.03*np.random.default_rng(1).standard_normal(len(t))]*2,1)
    pcm=np.pad(pcm,((0,max(0,frames*1600-len(pcm))),(0,0)))[:frames*1600]
    return (pcm*.6/max(1e-9,np.abs(pcm).max())).astype('<f4')
def click():
    n=np.arange(240)
    return (.9*np.sin(2*np.pi*3000*n/48000)*np.exp(-n/40)).astype(np.float32)

def render(page,view,frames,mode,codec,audio):
    with page.expect_download(timeout=600000) as pending:
        stats=page.evaluate("""async ([vertical,frames,mode,codec,flashes,bed,click])=>{
          const {project,make}=await import('./edit.js')
          const {media}=await import('./media.js')
          const {render}=await import('./render.js')
          const decode=b=>new Float32Array(Uint8Array.from(atob(b),c=>c.charCodeAt(0)).buffer)
          const p=project(false)
          p.tall=vertical
          const white=document.createElement('canvas');white.width=white.height=64
          const g=white.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,64,64)
          media.set('flash',{image:white,kind:'image',name:'flash'})
          const music=decode(bed),length=frames*1600
          const a=new AudioBuffer({length,sampleRate:48000,numberOfChannels:2})
          for(let ch=0;ch<2;ch++)a.getChannelData(ch).set(music.filter((_,i)=>i%2===ch))
          const c=new AudioBuffer({length,sampleRate:48000,numberOfChannels:2}),shape=decode(click)
          for(const f of flashes)for(let ch=0;ch<2;ch++)c.getChannelData(ch).set(shape,f*1600)
          media.set('bed',{audio:a,kind:'audio',name:'bed'});media.set('clicks',{audio:c,kind:'audio',name:'clicks'})
          p.tracks[0].clips.push(make('text','SO-101 open-source robot arm',0,frames,{size:52,y:35}))
          for(const f of flashes)p.tracks[2].clips.push(make('image','flash',f,1,{src:'flash',scale:40}))
          p.tracks[3].clips.push(make('audio','bed',0,frames,{src:'bed'}))
          p.tracks[4].clips.push(make('audio','clicks',0,frames,{src:'clicks'}))
          const {blob,...result}=await render(p,{mode,audio:codec,short:1080})
          const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='x.mp4';link.click()
          return result
        }""",[view=='vertical',frames,mode,codec,flashes(frames),base64.b64encode(audio.tobytes()).decode(),base64.b64encode(click().tobytes()).decode()])
    return pending.value,stats

def check(file,frames,codec,w,h,delay):
    data=file.read_bytes()
    streams=json.loads(run('ffprobe','-v','error','-show_streams','-show_format','-of','json',str(file)))
    v,a=streams['streams']
    assert v['codec_name']=='h264' and int(v['nb_frames'])==frames and (v['width'],v['height'])==(w,h)
    assert v['avg_frame_rate']=='30/1' and abs(float(v['duration'])-frames/30)<1e-5
    top=boxes(data);kinds=[k for k,_,_ in top]
    assert kinds[:2]==['ftyp','moov'] and kinds[-1]=='mdat' and set(kinds)<={'ftyp','moov','free','mdat'},kinds
    elst=edit_list(data,top[1])
    if codec=='alac':
        assert a['codec_name']=='alac' and elst is None
    else:
        assert a['codec_name']=='aac' and a['profile']=='LC' and a['sample_rate']=='48000' and a['channels']==2
        assert elst[:2]==(1,frames*1600) and (delay is None or elst[2]==delay),elst
        assert 128000<=int(a['bit_rate'])<=200000,a['bit_rate']
    assert abs(float(a['duration'])-frames/30)<1e-3,a['duration']
    run('ffmpeg','-nostdin','-v','error','-xerror','-i',str(file),'-map','0','-f','null','-')
    luma=np.frombuffer(run('ffmpeg','-v','error','-i',str(file),'-vf','scale=32:18,format=gray','-f','rawvideo','-'),np.uint8).reshape(-1,18*32).mean(1)
    lit=[i for i,y in enumerate(luma) if y>200]
    assert lit==flashes(frames),lit
    pcm=np.frombuffer(run('ffmpeg','-v','error','-i',str(file),'-map','0:a','-f','f32le','-ac','1','-'),'<f4')
    # FFmpeg 6 applies the edit list start but not its end, like its own AAC muxer.
    assert frames*1600<=len(pcm)<frames*1600+1024,len(pcm)
    ref,offsets=click(),[]
    for f in flashes(frames):
        at=f*1600;seg=pcm[at-2400:at+2400]-np.convolve(pcm[at-2400:at+2400],np.ones(64)/64,'same')
        corr=np.correlate(seg,ref,'valid')
        offsets.append((int(np.argmax(corr))-2400)/48)
    level=float(np.sqrt(np.mean(np.square(pcm))))
    return {'boxes':kinds,'edit':elst,'audio':a['codec_name'],'profile':a.get('profile'),
        'audio_kbps':int(a['bit_rate'])//1000,'video_kbps':int(v['bit_rate'])//1000,
        'flash_frames':lit,'click_offsets_ms':offsets,'rms':round(level,3)}

def play(context,file,frames):
    page=context.new_page()
    page.route('**/x-play.mp4',lambda r:r.fulfill(body=file.read_bytes(),content_type='video/mp4'))
    page.goto(URL+'workbench.css')
    result=page.evaluate("""async frames=>{
      const v=document.createElement('video');v.src='x-play.mp4';document.body.append(v)
      await new Promise((ok,bad)=>{v.onloadedmetadata=ok;v.onerror=()=>bad(Error('error '+v.error?.code))})
      const ctx=new AudioContext(),meter=ctx.createAnalyser(),buf=new Float32Array(2048)
      ctx.createMediaElementSource(v).connect(meter);meter.connect(ctx.destination)
      let loud=0
      const timer=setInterval(()=>{meter.getFloatTimeDomainData(buf);loud=Math.max(loud,Math.sqrt(buf.reduce((s,x)=>s+x*x,0)/buf.length))},50)
      await ctx.resume();await v.play()
      await new Promise(ok=>v.onended=ok)
      clearInterval(timer)
      return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,ended:v.ended,
        audioBytes:v.webkitAudioDecodedByteCount,videoBytes:v.webkitVideoDecodedByteCount,
        dropped:v.getVideoPlaybackQuality().droppedVideoFrames,frames:v.getVideoPlaybackQuality().totalVideoFrames,loudest:loud}
    }""",frames)
    page.close()
    assert result['ended'] and abs(result['duration']-frames/30)<.03 and result['audioBytes']>0 and result['loudest']>.01,result
    return result

parser=argparse.ArgumentParser();parser.add_argument('out');parser.add_argument('--audio');parser.add_argument('cases',nargs='*')
args=parser.parse_args()
out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM'),
        args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    print('Chrome',browser.version,flush=True)
    for case in args.cases or ['wide/150/compact','vertical/90/balanced','wide/90/blood','wide/90/balanced/alac','wide/150/compact/shim']:
        view,frames,mode,*extra=case.split('/');frames=int(frames);shim='shim' in extra;codec='alac' if 'alac' in extra else 'aac'
        context=browser.new_context(accept_downloads=True)
        if shim:
            original=(ROOT/'docs/studio/export-worker.js').read_text()
            context.route('**/docs/studio/export-worker.js',lambda r:r.fulfill(body="import './x-shim.js'\n"+original,content_type='text/javascript'))
            context.route('**/docs/studio/x-shim.js',lambda r:r.fulfill(body=SHIM,content_type='text/javascript'))
        page=context.new_page()
        page.on('pageerror',lambda e:print('page error',e,flush=True))
        page.goto(URL+'workbench.css')
        download,stats=render(page,view,frames,mode,codec,bed(args.audio,frames))
        file=out/('x-'+case.replace('/','-')+'.mp4');download.save_as(file)
        assert stats['bytes']==file.stat().st_size
        w,h=(1080,1920) if view=='vertical' else (1920,1080)
        encoder=stats.get('audioEncoder')
        report=check(file,frames,codec,w,h,2112 if shim else 1024 if encoder=='Blood' else None)
        report['encoder']=encoder
        if codec=='aac':
            assert not shim or encoder=='browser',report
            assert max(abs(x) for x in report['click_offsets_ms'])<=1,report
            report['chrome']=play(context,file,frames)
        print('PASS',file.name,json.dumps(report),flush=True)
        context.close()
    browser.close()
