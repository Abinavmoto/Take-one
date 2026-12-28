"""Read a full local video in Chromium. Supply an optional folder containing
the two pinned English speech files to also test offline ASR, restart and reuse.
Example: CHROMIUM=/path/to/chromium python3 web/tests/interview_long.py movie.webm [speech-dir]
"""
import json, os, sys, time, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

server=ThreadingHTTPServer(('127.0.0.1',0),Quiet)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
video=Path(sys.argv[1]).resolve()
asr=len(sys.argv)>2
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=browser.new_page()
    outside=[]
    page.on('request',lambda r:outside.append(r.url) if r.url.startswith(('http:', 'https:')) and not r.url.startswith(url.split('/docs')[0]+'/') else None)
    page.route('https://**/*',lambda route:route.abort())
    page.on('console',lambda msg:print(msg.text[:200],flush=True) if msg.type in ('log','error') else None)
    def attach():
        page.goto(url+'index.html')
        page.wait_for_selector('body[data-ready]')
        page.evaluate("""()=>{document.body.insertAdjacentHTML('beforeend','<input type="file" id="movie"><input type="file" multiple id="pack">')}""")
        page.set_input_files('#movie',video)
        page.evaluate("""async()=>{
          const {ingest}=await import('./media.js')
          const {fingerprint}=await import('./interview-store.js')
          window.a=await ingest(document.querySelector('#movie').files[0])
          window.digest=await fingerprint(a.blob)
          console.log(a.len+' project frames')
        }""")
    attach()
    start=time.monotonic()
    if asr:
        page.set_input_files('#pack',[Path(sys.argv[2])/n for n in ('vosk.js','model.tar.gz')])
        for stop in (1,0):
            report=page.evaluate("""async stop=>{
              const {speechKey,indexInterview}=await import('./interview-index.js')
              const key=speechKey(digest,'en')
              let count=0
              const opts={key,language:'en',files:[...document.querySelector('#pack').files],
                signal:new AbortController().signal,shouldPause:()=>stop&&count>=stop,
                onWindow:w=>{count++;console.log([w.start,w.end,w.reader,w.words.length,Math.round(performance.now())].join(' '))}}
              const {windows,failures,paused}=await indexInterview(a,opts)
              let cacheMs
              if(!stop){
                const began=performance.now()
                const again=await indexInterview(a,{...opts,files:[],onWindow:()=>{throw Error('Repeated speech')}})
                cacheMs=performance.now()-began
                if(again.windows.length!==windows.length)throw Error('Incomplete cached pass')
              }
              const {mergeWindows}=await import('./interview-rank.js')
              const {words,flags}=mergeWindows(windows)
              return {count,cores:windows.length,failures,paused,expected:Math.ceil(a.len/3600),
                words:words.length,cacheMs,silent:windows.filter(w=>w.silent).length,flags:flags.length}
            }""",stop)
            print(report,flush=True)
            assert not report['failures'] and report['cores']==(stop or report['expected'])
            if stop:attach()
            else:assert report['count']==report['expected']-1
    else:
        report=page.evaluate("""async()=>{
          const {readInterviewAudio}=await import('./interview-audio.js')
          const rows=[]
          for(let start=0;start<a.len;start+=3600){
            const from=Math.max(0,start-90),end=Math.min(a.len,start+3690)
            const {buffer,reader}=await readInterviewAudio(a,from,end-from,{progress:m=>{if(m.includes('playback speed'))console.log(m)}})
            if(buffer.length!==(end-from)*1600)throw Error('Sample count mismatch')
            rows.push({start,end,reader,voice:buffer.getChannelData(0).some(s=>Math.abs(s)>.02)})
            console.log(start+' '+reader+' '+Math.round(performance.now()))
          }
          return {cores:rows.length,audible:rows.filter(r=>r.voice).length,readers:[...new Set(rows.map(r=>r.reader))]}
        }""")
    report.update(elapsed=round(time.monotonic()-start,3),browser=browser.version,external=len(outside))
    print(json.dumps(report),flush=True)
    assert not outside
    browser.close()
