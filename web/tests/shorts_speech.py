"""Smoke-test English selection and range audio in Chromium.

Use the speech fixtures in web/transcription/README.md and a short WebM
with speech or other audible sound at 6-7.5 seconds.
CHROMIUM=/path/to/chromium python3 web/tests/shorts_speech.py /path/to/speech-fixtures /path/to/video.webm
"""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
import hashlib, os, sys

base=Path(sys.argv[1]).resolve()
pins={
    'vosk.js':'29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c',
    'model.tar.gz':'3bbf14cdab784964e2a6bf7347627b09ee747ab757c15a004ece788814309ad3',
    'jfk.wav':'59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e',
}
for name,digest in pins.items():
    assert hashlib.sha256((base/name).read_bytes()).hexdigest()==digest, name
hits=[]
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        if self.path in ('/vosk.js','/model.tar.gz'):
            hits.append(self.path)
            data=(base/self.path[1:]).read_bytes()
            mime='application/octet-stream'
        elif self.path=='/docs/studio/transcribe-engine.js':
            # Mirror the pinned assets over local HTTP. Keep the production
            # cache, model checks and recognizer worker intact.
            src=Path('docs/studio/transcribe-engine.js').read_text()
            data=src.replace('https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js','/vosk.js').replace(
                'https://fiddle-app.github.io/voice-models/vosk-model-small-en-us-0.15.tar.gz','/model.tar.gz').encode()
            mime='application/javascript'
        else:return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':960})
    page.set_default_timeout(150000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print(m.type,m.text[:170],flush=True) if m.type=='error' else None)

    page.goto(url+'?shorts=1')
    page.set_input_files('#primaryAssetFile',sys.argv[2])
    page.wait_for_selector('#shortForm:enabled')
    page.click('#captureOptions summary')
    page.set_input_files('#micAssetFile',base/'jfk.wav')
    page.wait_for_selector('#shortForm:enabled')
    page.select_option('#cutLanguage','en')
    page.click('#findShorts')
    page.wait_for_selector('#shortForm:enabled')
    print(page.inner_text('#cutStatus'),flush=True)
    print(page.inner_text('#cutResults'),flush=True)
    assert page.locator('.picks button').count()>=1
    page.click('#shortBuild')
    page.wait_for_selector('#modal',state='hidden')
    transcript=page.locator('.clip.text').evaluate_all("els=>els.map(e=>e.title).join(' ')")
    print(transcript,flush=True)
    assert 'country' in transcript and 'american' in transcript
    assert not errors,errors
    page.wait_for_function("document.getElementById('saveStatus').textContent==='Saved locally'")
    # Exercise range-only audio import without allocating 512 MB of decoded data.
    check=page.evaluate('''async()=>{
      const {ingest,media}=await import('./media.js')
      const {extractAudio}=await import('./long-audio.js')
      const src=[...media.values()].find(a=>a.kind==='video').blob
      const large=new Blob(Array.from({length:Math.ceil(537000000/src.size)},()=>src),{type:'video/webm'})
      const a=await ingest(large,'padded.webm')
      const wav=await extractAudio(a,180,45)
      return [large.size,a.rangeAudio,!!a.audio,wav.size]
    }''')
    print('Padded fixture',check,flush=True)
    assert check[1:]==[True,False,288044]
    browser.close()
print('PASS')
