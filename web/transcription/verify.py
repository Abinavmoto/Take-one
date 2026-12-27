"""Browser integration test with the real engine, real model and reference speech.

From the repository root, set CHROMIUM if Playwright's default is unavailable.
Pass a folder containing vosk.js, model.tar.gz and jfk.wav. For ASR_TAMIL=1 see README.md.
"""
import hashlib
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
fixtures = Path(sys.argv[1]).resolve()
tamil = os.getenv('ASR_TAMIL') == '1'
local = tamil or bool(os.getenv('ASR_LOCAL'))
sample = (fixtures / ('sample.wav' if tamil else 'jfk.wav')).read_bytes()
digest = ('449d0c9516dc1cf0d5082f0ffdb744b858dd0bb67033e2c02a13ea989987b439' if tamil else
          '59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e')
assert hashlib.sha256(sample).hexdigest() == digest
requests = []
class Local(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(root / 'docs/studio'), **kwargs)
    def log_message(self, *args):
        pass
    def do_GET(self):
        requests.append(self.path)
        if self.path=='/sample.wav':
            payload=sample
            mime='audio/wav'
        elif self.path in ('/vosk.js','/model.tar.gz'):
            payload=(fixtures/self.path[1:]).read_bytes()
            mime='application/octet-stream'
        elif self.path=='/transcribe-engine.js':
            src=(root/'docs/studio/transcribe-engine.js').read_text()
            # Use the exact downloaded bytes via loopback, with real verification.
            payload=src.replace('https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js','/vosk.js').replace(
                'https://fiddle-app.github.io/voice-models/vosk-model-small-en-us-0.15.tar.gz','/model.tar.gz').encode()
            mime='application/javascript'
        elif self.path=='/fixture':
            payload=b'<!doctype html><link rel="stylesheet" href="/workbench.css"><dialog id="modal"></dialog>'
            mime='text/html'
        else:
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

def errors(reference, transcript):
    row=list(range(len(transcript)+1))
    for i,a in enumerate(reference):
        nxt=[i+1]
        for j,b in enumerate(transcript):
            nxt.append(min(row[j]+(a!=b),row[j+1]+1,nxt[j]+1))
        row=nxt
    return row[-1]

test = """async ()=>{
  const {transcribePanel}=await import('./transcribe.js')
  const {recognize,modelCached}=await import('./transcribe-engine.js')
  const {media,audioContext}=await import('./media.js')
  const {make,project,subtitles,parseSRT}=await import('./edit.js')
  const buf=await audioContext().decodeAudioData(await (await fetch('/sample.wav')).arrayBuffer())
  const padded=new AudioBuffer({numberOfChannels:2,length:buf.length+24000,sampleRate:48000})
  padded.copyToChannel(buf.getChannelData(0),1,24000)
  media.set('reference',{audio:padded})
  const c=make('audio','Reference',45,Math.round(30*buf.duration),{off:15,src:'reference'})
  const p=project(false)
  p.tracks[3].clips.push(c)
  const history=[],modal=document.querySelector('dialog')
  const api={p,selected:c,f:c.start,modal,notify:console.info,close:()=>modal.close(),
    title:(name,html)=>{modal.innerHTML=html;if(!modal.open)modal.showModal()},
    commit:fn=>{history.push(structuredClone(p));fn()}}
  transcribePanel(api)
  window.fixture={p,c,history,modal,padded,recognize,modelCached,parseSRT,subtitles}
}"""

with sync_playwright() as pw:
    server=ThreadingHTTPServer(('127.0.0.1',0),Local)
    Thread(target=server.serve_forever,daemon=True).start()
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    context=b.new_context()
    page=context.new_page()
    page.set_default_timeout(300000)
    page.on('crash',lambda _: print('Chromium target crashed',flush=True))
    page.on('pageerror',lambda e: print('Page error',str(e)[:240],flush=True))
    page.goto(f'http://127.0.0.1:{server.server_port}/fixture')
    page.evaluate(test)
    page.wait_for_selector('#startTranscribe:enabled')
    if tamil:
        page.select_option('#transcribeLanguage','ta')
        page.wait_for_selector('#startTranscribe:enabled')
    if local:
        names = (('ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm',
                  'model.int8.onnx','tokens.txt') if tamil else ('model.tar.gz','vosk.js'))
        page.set_input_files('#speechFiles',[str(fixtures/n) for n in names])
        assert page.text_content('#startTranscribe')=='Transcribe locally'
    print('Opening speech worker',flush=True)
    page.evaluate("window.started=performance.now();document.querySelector('#startTranscribe').click()")
    page.wait_for_selector('#transcribeReview textarea, #transcribeStatus:not(:empty)')
    if page.locator('#transcribeStatus').count():
        raise AssertionError(page.locator('#transcribeStatus').inner_text())
    elapsed=page.evaluate('performance.now()-started')
    lines=page.locator('#transcribeReview textarea').evaluate_all('items=>items.map(x=>x.value)')
    ref='and so my fellow americans ask not what your country can do for you ask what you can do for your country'.split()
    if tamil:
        ref='இது வேதியியல் ph என அழைக்கப்படுகிறது நீங்கள் சிவப்பு முட்டைக்கோஸ் சாற்றைப் பயன்படுத்தி ஒரு குறிகாட்டியை உருவாக்கலாம்'.split()
    err=errors(ref,' '.join(lines).lower().split())
    print({'lines':lines,'edits':err,'reference_words':len(ref),'wer':err/len(ref),'cold_ms':round(elapsed)},flush=True)
    assert err/len(ref)<=0.3
    assert page.evaluate('fixture.modelCached("ta")' if tamil else 'fixture.modelCached()')
    page.locator('#transcribeReview textarea').first.fill('Corrected line')
    page.click('#applyTranscription')
    cues=page.evaluate("""()=>{
      const {p,history,parseSRT,subtitles}=fixture
      if(history.length!==1||history[0].tracks[0].clips.length)throw Error('Undo snapshot missing.')
      return parseSRT(subtitles(p)).map(c=>[c.start,c.start+c.len,c.name])
    }""")
    print(cues,flush=True)
    assert len(cues)==len(lines) and cues[0][2]=='Corrected line'
    assert all(45<=start<end<=(279 if tamil else 375) for start,end,_ in cues)
    assert all(a[1]<=b[0] for a,b in zip(cues,cues[1:]))
    before=len(requests)
    context.set_offline(True)
    cuts=page.evaluate("""async()=>{
      const {fillerRanges}=await import('./transcribe-engine.js')
      const source=[{start:90,end:105,text:'One'}, {start:105,end:114,text:'Um,'},
                    {start:115,end:120,text:'உம்'}, {start:121,end:128,text:'uh',score:.4}]
      const original=JSON.stringify(source)
      const both=await fillerRanges(source,{language:'ta'})
      const en=await fillerRanges(source)
      if(JSON.stringify(source)!==original)throw Error('Original words changed')
      return [both.map(c=>[c.start,c.end]),en.length]
    }""")
    assert cuts==[[[106,114],[115,120]],1]
    print('Rerunning offline',flush=True)
    second=page.evaluate("""async language=>{
      const {recognize,padded,c}=fixture
      const t=performance.now()
      const abort=new AbortController()
      abort.abort()
      try{await recognize([{buffer:padded,clip:c}],{signal:abort.signal});throw Error('abort was ignored')}
      catch(e){if(e.name!=='AbortError')throw e}
      const result=await recognize([{buffer:padded,clip:{...c,len:114,start:0}},
        {buffer:padded,clip:{...c,id:'last',off:15+((language==='ta')?120:216),len:114,start:160}}],{language})
      if(!result.words.length||result.words.some(w=>!(w.start<w.end&&
         ((w.start>=0&&w.end<=114)||(w.start>=160&&w.end<=274)))))throw Error('Word alignment')
      return [result.cues.map(c=>[c.start,c.len,c.text]),performance.now()-t]
    }""",'ta' if tamil else 'en')
    print('offline',second,flush=True)
    assert len(requests)==before
    assert any(start<114 for start,_,_ in second[0]) and any(start>=160 for start,_,_ in second[0])
    assert requests.count('/model.tar.gz')==requests.count('/vosk.js')==(0 if local else 1)
    print('PASS timed editable captions, single undo, cache, abort, fully offline two-clip rerun')
    b.close()
    server.shutdown()
