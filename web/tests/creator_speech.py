"""Run from the repository root with CHROMIUM set and the directory of the
three public fixtures documented in web/transcription/README.md as argument."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
import hashlib, os, sys, time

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
    page.goto(url+'?create=1')
    page.fill('#brief','Create a 12 second gear animation with voice-over for YouTube.')
    page.fill('#seconds','12')
    page.select_option('#format','wide')
    page.set_input_files('#dFiles',base/'jfk.wav')
    page.check('#asr')
    assert page.input_value('#dAudio')
    page.uncheck('#dLabels')
    start=time.monotonic()
    page.click('#buildScenes')
    print('Started storyboard with English transcription',flush=True)
    page.wait_for_selector('#applyPlan, #dError:not(:empty)')
    assert page.locator('#applyPlan').count(),page.inner_text('#dError')
    page.locator('summary',has_text='Review transcript').click()
    lines=page.locator('#dCues input')
    transcript=lines.evaluate_all('els=>els.map(el=>el.value)')
    words=' '.join(transcript).lower().split()
    ref='and so my fellow americans ask not what your country can do for you ask what you can do for your country'.split()
    print('Recognized',len(words),'words in',len(transcript),'captions in',round(time.monotonic()-start,2),'s',flush=True)
    assert words==ref,transcript
    assert sorted(hits)==['/model.tar.gz','/vosk.js']
    lines.first.fill('Revised opening line')
    page.click('#applyPlan')
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    page.goto(url)
    page.wait_for_selector('body[data-ready=true]')
    assert page.locator('.clip.audio').count()==1
    assert page.locator('.clip.text').count()==len(transcript)
    assert page.locator('.clip.model').count()>0
    assert page.get_by_text('Revised opening line',exact=True).count()>=1
    assert not errors,errors
    print('PASS storyboard, transcript edit, apply and restore with audio and 3D',flush=True)
    browser.close()
