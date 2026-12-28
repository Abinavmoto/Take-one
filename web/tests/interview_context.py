"""Review an exact phrase against the source before making a draft.
CHROMIUM=/path/to/chromium python3 web/tests/interview_context.py source.webm
Use a browser-readable local video of at least 35 seconds. The subtitles below
are synthetic and check only editing behavior. No speech model is needed.
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import os,sys

class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/?interview=1'
video=Path(sys.argv[1]).resolve()
subtitles=b"""1
00:00:15,000 --> 00:00:20,000
How did you solve the motor problem?

2
00:00:20,000 --> 00:00:25,000
The motor design reduced power and cost.

3
00:00:25,000 --> 00:00:30,000
But it required new control software.

4
00:00:30,000 --> 00:00:35,000
The result was a much faster machine."""

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    p=browser.new_page(viewport={'width':1360,'height':860})
    p.set_default_timeout(45000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('http://127.0.0.1:', 'blob:','data:')) else r.abort())
    def idle(): p.wait_for_selector('#ivFile:enabled',state='attached')
    def bounds(): return [p.input_value('#ivIn'),p.input_value('#ivOut')]
    try:
        p.goto(url)
        idle()
        p.set_input_files('#ivFile',video)
        idle()
        p.set_input_files('#ivSrt',dict(name='talk.srt',mimeType='text/plain',buffer=subtitles))
        idle()
        p.fill('#ivQuery','motor design')
        p.wait_for_selector('#ivResults [data-range="600-750"]')
        assert bounds()==['20','25']
        assert p.locator('#ivText textarea').count()==1
        assert 'preceding question' in p.inner_text('#ivRisks')
        assert 'qualification' in p.inner_text('#ivRisks')
        assert p.is_disabled('#ivSave') and p.is_disabled('#ivEdit')
        assert p.locator('#ivDrafts [data-job]').count()==0
        for w in [360,390,1360]:
            p.set_viewport_size({'width':w,'height':860})
            assert p.evaluate('''()=>['#modal','#ivReview'].every(s=>{
              const el=document.querySelector(s); return el.scrollWidth<=el.clientWidth+1
            })''')
        p.check('#ivAck')
        assert p.is_enabled('#ivSave') and p.is_enabled('#ivEdit')
        p.fill('#ivOut','30')
        assert p.is_disabled('#ivSave') and not p.is_checked('#ivAck')
        p.fill('#ivOut','25')
        assert p.is_disabled('#ivEdit')
        p.check('#ivAck')
        p.click('#ivSave')
        idle()
        assert p.locator('#ivDrafts [data-job]').count()==1
        dialogs=[]
        def dismiss(dialog):
            dialogs.append(dialog.message)
            dialog.dismiss()
        p.once('dialog',dismiss)
        p.click('#ivDrafts button:text("Open")')
        idle()
        assert len(dialogs)==1 and 'qualification' in dialogs[0]
        assert p.is_visible('#ivReview')
        p.click('#ivInclude')
        assert bounds()==['15','30']
        assert p.locator('#ivText textarea').count()==3
        assert p.is_hidden('#ivReview') and p.is_enabled('#ivEdit')
        p.click('#ivEdit')
        p.wait_for_selector('#modal',state='hidden')
        assert p.inner_text('#total')=='00:00:15:00'
        assert p.locator('.clip.text[title*="control software"]').count()==1
        assert not errors,errors
        print('PASS local context review, exact hit, responsive layout, acknowledgement reset, saved draft guard and complete 15 s timeline')
    finally:
        if errors:print(errors)
        browser.close()
        server.shutdown()
