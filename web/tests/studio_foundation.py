"""Studio entry points, recovery and post-hour gain in two real Blood exports.
Use the two-hour WebM from web/tests/interview_fixture.sh. The one subtitle
is synthetic. Stream decoding is checked independently with FFmpeg.
CHROMIUM=/path/to/chromium python3 web/tests/studio_foundation.py /tmp/two.webm
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import os
import subprocess
import sys
import numpy as np
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}/'
video = Path(sys.argv[1]).resolve()
srt = '1\n01:00:01,500 --> 01:00:02,000\nA timing reference.\n'
with sync_playwright() as pw, TemporaryDirectory() as tmp:
    subs = Path(tmp) / 'long.srt'
    subs.write_text(srt)
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    p = browser.new_page(viewport={'width': 1360, 'height': 850})
    p.add_init_script('window.showSaveFilePicker=undefined')
    p.set_default_timeout(90000)
    errors, outside = [], []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('request', lambda r: outside.append(r.url) if r.url.startswith('http') and not r.url.startswith(origin) else None)
    p.route('https://**/*', lambda r: r.abort())

    def ready():
        p.wait_for_selector('body[data-ready=true]')

    def index_ready():
        p.wait_for_selector('#ivFile:enabled', state='attached')

    def saved():
        p.wait_for_selector('#saveStatus:text("Saved locally")')

    def export(name):
        p.click('#export')
        p.select_option('#size', '360')
        p.select_option('#encoder', 'balanced')
        p.click('#run')
        p.wait_for_selector('#download')
        with p.expect_download() as download:
            p.click('#download')
        out = Path(tmp) / (name + '.mp4')
        download.value.save_as(out)
        p.click('#done')
        raw = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', str(out),
                                       '-vn', '-f', 's16le', '-ac', '2', '-ar', '48000', '-'])
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float64)
        assert len(samples) == 48000
        return samples

    try:
        p.goto(origin + 'docs/studio/')
        ready()
        p.click('#next')
        p.click('#split')
        saved()
        for width in (320, 360, 375, 390, 420, 500, 540, 641, 768, 800, 801, 850, 990, 1024, 1360):
            p.set_viewport_size({'width': width, 'height': 844})
            overflow = p.evaluate("""()=>{
              const issues=[]
              for(const sel of ['header','#studioActions','nav','#tools','#playbar']){
                const el=document.querySelector(sel)
                if(el.scrollWidth>el.clientWidth+1)issues.push([sel,el.scrollWidth,el.clientWidth])
              }
              for(const id of ['file','undo','redo','saveStatus','name','interviewsButton','createAI','record','export']){
                const rect=document.getElementById(id).getBoundingClientRect()
                if(!rect.width||rect.left<0||rect.right>innerWidth+1||rect.bottom>document.querySelector('header').offsetHeight)
                  issues.push([id,rect.x,rect.width,rect.bottom])
              }
              return issues
            }""")
            assert not overflow, (width, overflow)
        p.set_viewport_size({'width': 390, 'height': 844})
        p.click('#undo')
        assert p.locator('.clip').count() == 5
        p.click('#redo')
        assert p.locator('.clip').count() == 6
        p.click('#interviewsButton')
        index_ready()
        p.click('#ivClose')
        saved()
        p.set_viewport_size({'width': 1360, 'height': 844})
        print('PASS header layout, touch-accessible undo, redo and interview launch', flush=True)

        # SRT is deliberately first. Normal imports reject cues past one hour.
        p.set_input_files('#files', [subs, video])
        index_ready()
        assert 'SRT' in p.inner_text('#ivCoverage'), p.inner_text('#ivStatus')
        assert p.locator('.clip').count() == 6
        # A second SRT must not silently wipe the existing transcript.
        prompts = []
        def decline(dialog):
            prompts.append(dialog.message)
            dialog.dismiss()
        p.once('dialog', decline)
        p.set_input_files('#ivSrt', {'name': 'other.srt', 'mimeType': 'text/plain',
                                    'buffer': srt.replace('timing reference', 'different line').encode()})
        index_ready()
        assert len(prompts) == 1 and 'Kept the existing' in p.inner_text('#ivStatus')
        p.click('#ivClose')
        p.wait_for_selector('#recentInterview')
        assert video.name in p.inner_text('#recentInterview')
        p.reload()
        ready()
        p.click('#recentInterview')
        index_ready()
        assert 'SRT' in p.inner_text('#ivCoverage')
        if p.is_disabled('#ivEdit'):
            assert p.locator('#ivStorage').evaluate('el=>el.open')
            p.set_input_files('#ivFile', video)
            index_ready()
        p.fill('#ivQuery', 'timing reference')
        p.wait_for_selector('[data-range="108045-108060"]')
        p.click('#ivEdit')
        p.wait_for_selector('#modal', state='hidden')
        saved()
        assert p.inner_text('#total') == '00:00:00:15'
        p.click('#createAI')
        p.wait_for_selector('#dLong')
        p.click('#dIndexLong')
        index_ready()
        assert 'SRT' in p.inner_text('#ivCoverage')
        p.click('#ivClose')
        assert p.locator('.clip.video').count() == 1
        print('PASS full interview + SRT import, metadata recovery, source relink and storyboard handoff', flush=True)

        original = export('original')
        p.locator('.clip.video').click()
        volume = p.locator('[data-prop=volume]')
        volume.evaluate("""el=>{
          el.value=.5
          for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}))
        }""")
        saved()
        p.reload()
        ready()
        p.locator('.clip.video').click()
        assert volume.input_value() == '0.5'
        reduced = export('reduced')
        assert np.max(np.abs(original)) > 200
        assert np.max(np.abs(reduced - original * .5)) <= 1
        assert not errors and not outside, (errors, outside)
        print('PASS 01:00:01.5 → 01:00:02.0, gain persisted, decoded 50% level within one integer unit, zero external requests')
    except Exception:
        print('Dialog', p.locator('dialog[open]').all_inner_texts()[:1], errors, outside, flush=True)
        raise
    finally:
        browser.close()
        server.shutdown()
