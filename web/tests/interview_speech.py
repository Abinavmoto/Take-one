"""Exercise real IndexedDB transactions and cross-tab locks with injected audio
and ASR. Optionally test the real speech pack using the pinned fixtures from
web/transcription/README.md (ASR_TAMIL=1 for Tamil). From the repository root run
CHROMIUM=/path/to/chromium python3 web/tests/interview_speech.py [fixture-dir]
"""
import hashlib
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Studio(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).resolve().parents[2] / 'docs/studio'), **kwargs)

    def do_GET(self):
        if self.path!='/fixture':
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type','text/html')
        self.end_headers()
        self.wfile.write(b'<!doctype html><input id="pack" type="file" multiple>')

    def log_message(self, *args):
        pass


# Both tabs point at the same origin. Block inside one reader or inside
# onWindow to distinguish interruption before and after an atomic commit.
setup = """async()=>{
  const {speechKey,loadWindows,indexInterview,deleteWindows}=await import('./interview-index.js')
  const key=speechKey('recovery-fixture')
  const data=new Float32Array(126*48000)
  data[200]=.1
  const reads=[]
  const audio={async readInterviewAudio(asset,start,len){
    reads.push(start)
    if(window.halt==='read')await new Promise(()=>{})
    const samples=data.subarray(0,len*1600)
    return {buffer:{sampleRate:48000,numberOfChannels:1,length:samples.length,getChannelData:()=>samples},reader:'fixture'}
  }}
  const open=async()=>({close(){},async run([{clip}]){
    const start=clip.start
    return {words:[{start,end:start+3,text:'sample'}],cues:[{start,len:3}]}
  }})
  window.run=()=>indexInterview({len:216000},{key,onWindow:async()=>{
    if(window.halt==='commit'){window.committed=true;await new Promise(()=>{})}
    window.halt='read'
  }},{audio,open})
  // Closing the renderer and releasing its Web Locks are asynchronous.
  // Await actual lock handoff rather than racing the teardown with ifAvailable.
  window.handoff=()=>navigator.locks.request('take-one/speech/'+key,{signal:AbortSignal.timeout(10000)},()=>{})
  window.state={reads,load:async()=>(await loadWindows(key)).length,remove:()=>deleteWindows(key)}
}"""

# Insert the same known voice on the second channel of two independent
# two-minute cores. The last interval is intentionally silent. Instrument
# the real worker count to catch accidental model reloads between calls.
speech="""async language=>{
  const {speechKey,indexInterview}=await import('./interview-index.js')
  const selected=[...document.querySelector('#pack').files]
  const files=selected.filter(f=>!f.name.endsWith('.wav'))
  const wave=selected.find(f=>f.name.endsWith('.wav'))
  const ctx=new OfflineAudioContext(1,1,48000)
  const voice=wave&&await ctx.decodeAudioData(await wave.arrayBuffer())
  const asset={len:2*3600+450},key=speechKey('voice-recovery',language)
  let workers=0
  const reads=[]
  const WorkerClass=Worker
  window.Worker=class extends WorkerClass {constructor(...args){super(...args);workers++}}
  const audio={readInterviewAudio:async(_,from,len)=>{
    reads.push(from)
    const buffer=new AudioBuffer({sampleRate:48000,numberOfChannels:2,length:len*1600})
    if(from<7110)buffer.copyToChannel(voice.getChannelData(0),1,5*48000)
    return {buffer,reader:'fixture'}
  }}
  const opts={files,key,language,shouldPause:()=>reads.length===2}
  const result=await indexInterview(asset,opts,{audio})
  if(!voice){
    const cached=await indexInterview(asset,{key,language},{audio})
    if(cached.windows.length!==3||!cached.windows[2].silent)throw Error('Invalid silent tail')
  }
  const lines=result.windows.slice(0,2).map(w=>{
    if(w.channel!==1||!w.cues.length||!w.words.length||w.words.some(word=>
      word.start<w.from+4*30||word.end>w.from+18*30))throw Error('Misaligned source speech')
    return w.words.map(x=>x.text)
  })
  if(result.failures.length)throw Error(JSON.stringify(result.failures))
  return {lines,reads,workers,paused:result.paused}
}"""


def distance(a,b):
    prev=list(range(len(b)+1))
    for i,x in enumerate(a):
        row=[i+1]
        for j,y in enumerate(b):
            row.append(min(prev[j]+(x!=y),row[-1]+1,prev[j+1]+1))
        prev=row
    return prev[-1]


def real_speech(page,folder,tamil):
    if tamil:
        names=['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm',
               'model.int8.onnx','tokens.txt','sample.wav']
        digest='449d0c9516dc1cf0d5082f0ffdb744b858dd0bb67033e2c02a13ea989987b439'
        reference='இது வேதியியல் ph என அழைக்கப்படுகிறது நீங்கள் சிவப்பு முட்டைக்கோஸ் சாற்றைப் பயன்படுத்தி ஒரு குறிகாட்டியை உருவாக்கலாம்'
    else:
        names=['model.tar.gz','vosk.js','jfk.wav']
        digest='59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e'
        reference='and so my fellow americans ask not what your country can do for you ask what you can do for your country'
    assert hashlib.sha256((folder/names[-1]).read_bytes()).hexdigest()==digest
    page.set_input_files('#pack',[folder/name for name in names])
    language='ta' if tamil else 'en'
    first=page.evaluate(speech,language)
    assert first['reads']==[0,3510] and first['workers']==1 and first['paused'],first
    words=reference.split()
    errors=[distance(words,line) for line in first['lines']]
    print({'language':language,'reference_words':len(words),'edits_per_padded_window':errors},flush=True)
    # This is a session and timing regression. Report recognition errors
    # separately from the quality benchmark on real continuous speech.
    assert all(set(words).intersection(line) for line in first['lines'])
    page.reload()
    page.evaluate("document.querySelector('#pack').value=''")
    second=page.evaluate(speech,language)
    assert second['reads']==[7110] and second['workers']==0 and not second['paused'],second
    assert second['lines']==first['lines']
    print('PASS one warm worker, pause, reload, resume, silent tail and cached rerun')


with sync_playwright() as pw:
    server=ThreadingHTTPServer(('127.0.0.1',0),Studio)
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu'])
    context=browser.new_context()
    remote=[]
    def guard(route):
        if route.request.url.startswith('http://127.0.0.1:'):
            route.continue_()
        else:
            remote.append(route.request.url)
            route.abort()
    context.route('http://**/*',guard)
    context.route('https://**/*',guard)

    def tab():
        page=context.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/fixture')
        page.evaluate(setup)
        return page

    a,b=tab(),tab()
    a.evaluate('()=>{window.job=run()}')
    a.wait_for_function('state.reads.length===2')
    assert b.evaluate('state.load()')==1
    for action in ('run()', 'state.remove()'):
        assert b.evaluate(f'async()=>{{try{{await {action};return false}}catch(e){{return e.message.includes("another tab")}}}}')
    a.close()
    b.evaluate('handoff()')
    b.evaluate('()=>{window.halt="commit";window.job=run()}')
    b.wait_for_function('window.committed===true')
    assert b.evaluate('state.load()')==2
    assert b.evaluate('state.reads')==[3510]
    b.reload()
    b.evaluate(setup)
    b.evaluate('handoff()')
    b.evaluate('()=>{window.job=run()}')
    b.wait_for_function('state.reads.length===2')
    assert b.evaluate('state.reads')==[7110,10710]
    assert b.evaluate('state.load()')==3
    b.close()
    c=tab()
    c.evaluate('handoff()')
    c.evaluate('state.remove()')
    assert c.evaluate('state.load()')==0
    if len(sys.argv)>1:
        real_speech(c,Path(sys.argv[1]).resolve(),os.getenv('ASR_TAMIL')=='1')
    assert not remote,remote
    browser.close()
    server.shutdown()
print('PASS real IndexedDB and two-tab recovery, before and after checkpoint commit')
