"""Browser test with synthetic canaries and a loopback relay only. Pass a local video >= 40s."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from threading import Thread, Event
from playwright.sync_api import sync_playwright
import json, os, sys

docs = Path(__file__).resolve().parents[2] / 'docs'
video = Path(sys.argv[1]).resolve()
subtitles = b"""1
00:00:15,000 --> 00:00:20,000
What was the design constraint?

2
00:00:20,000 --> 00:00:25,000
The motor design cost less for CANARY_PRIVATE.

3
00:00:25,000 --> 00:00:30,000
But it required new control software.

4
00:00:30,000 --> 00:00:35,000
CANARY_OUTSIDE never leaves.

5
00:00:35,000 --> 00:00:40,000
Safety check."""
posts, leaks = [], []
allow = Event()
class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        posts.append((self.path, raw, self.headers))
        if self.path.startswith('/redirect/'):
            self.send_response(307)
            self.send_header('Location', '/sink')
            self.end_headers()
            return
        if self.path.startswith('/stall/'):
            allow.wait(90)
        prop = dict(op='select', candidate=1, first=1, last=3, theme='engineering', reason='tradeoff', risk='qualification')
        if self.path.startswith('/bad/'):
            prop['last'] = 5
        response = dict(choices=[dict(finish_reason='stop',message=dict(role='assistant',content=json.dumps(dict(picks=[prop]))))])
        body = json.dumps(response).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

with ThreadingHTTPServer(('127.0.0.1',0),partial(Local,directory=docs)) as server, sync_playwright() as pw:
    origin = f'http://127.0.0.1:{server.server_port}'
    Thread(target=server.serve_forever,daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':1360,'height':900})
    page.set_default_timeout(90000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def network(route):
        req = route.request
        if not req.url.startswith((origin+'/', 'blob:', 'data:')) or 'CANARY' in req.url:
            leaks.append(req.url)
            route.abort()
        else:
            route.continue_()
    page.route('**/*',network)
    def idle():
        page.wait_for_selector('#ivFile:enabled',state='attached')
    def stage():
        page.wait_for_selector('#reviewDialog[open]')
    def shot(name):
        if os.environ.get('SHOTS'):
            page.screenshot(path=Path(os.environ['SHOTS']) / (name+'.png'))
    def open_review(path='v1'):
        print('Review',path, 'requests so far', len(posts), flush=True)
        page.click('#ivOnline')
        stage()
        assert page.locator('#rvGroups :checked').count()==0
        for i in range(1,4):
            page.check(f'#rvGroups [data-line="{i}"]')
        page.fill('[aria-label="Redact C1 / L2"]','The motor design cost less for [redacted].')
        page.fill('#rvRecipient','Local test provider')
        page.fill('#rvUrl',origin+'/'+path+'/chat/completions')
        page.fill('#rvModel','synthetic-review')
        page.fill('#rvGrant','TEMP_GRANT')
        page.fill('#rvBrief','CANARY_BRIEF keep the condition')
        page.select_option('#rvLang','1')
    def inspect():
        page.click('#rvPreview')
        page.wait_for_function("()=>!document.querySelector('#rvInspect').hidden||!document.querySelector('#rvStatus').textContent.includes('Nothing sent')")
        assert page.is_visible('#rvInspect'), page.inner_text('#rvStatus')
        assert page.is_disabled('#rvSend') and not page.is_checked('#rvConsent')
        raw = page.locator('#rvBody').text_content()
        body=json.loads(raw)
        data=json.loads(body['messages'][1]['content'])
        assert [c['id'] for c in data['candidates'][0]['lines']]==[1,2,3]
        assert body['model']==page.input_value('#rvModel')
        assert all(t not in raw for t in ('CANARY_PRIVATE','CANARY_OUTSIDE','TEMP_GRANT',video.name))
        assert 'CANARY_BRIEF' in raw and '[redacted]' in raw
        return raw.encode()
    def approve():
        page.check('#rvConsent')
        page.click('#rvSend')
    def bounds():
        return [page.input_value('#ivIn'),page.input_value('#ivOut')]
    def fit():
        assert page.evaluate("""()=>['#reviewDialog','#rvStage'].every(id=>{
          const e=document.querySelector(id);return e.scrollWidth<=e.clientWidth+1
        })""")
    try:
        page.goto(origin+'/studio/?interview=1')
        idle()
        page.set_input_files('#ivFile',video)
        idle()
        page.set_input_files('#ivSrt',dict(name='private.srt',mimeType='text/plain',buffer=subtitles))
        idle()
        page.fill('#ivQuery','motor design')
        page.wait_for_selector('#ivResults [data-range="600-750"]')
        assert bounds()==['20','25']
        open_review()
        page.evaluate("document.querySelector('#ivOut').value=24")
        page.click('#rvPreview')
        page.wait_for_function("document.querySelector('#rvStatus').textContent.includes('changed')")
        assert not posts
        page.click('#rvClose')
        page.fill('#ivOut','25')
        open_review()
        fit();shot('choose')
        page.set_viewport_size({'width':360,'height':780})
        fit();shot('phone')
        inspect();fit()
        page.click('#rvBack')
        page.fill('#rvModel','synthetic-revised')
        inspect()
        page.keyboard.press('Escape')
        assert not posts
        page.set_viewport_size({'width':1360,'height':900})
        open_review()
        expected=inspect();shot('preview')
        assert '[redacted]' in page.inner_text('#rvSummary') and 'CANARY_PRIVATE' not in page.inner_text('#rvSummary')
        page.check('#rvConsent')
        page.evaluate("document.querySelector('#rvSend').click()")
        assert not posts
        page.click('#rvSend')
        page.wait_for_selector('#rvPicks article')
        assert len(posts)==1 and posts[0][1]==expected
        headers=posts[0][2]
        assert headers['Authorization']=='Bearer TEMP_GRANT'
        assert not headers.get('Cookie') and not headers.get('Referer')
        assert bounds()==['20','25'] and not page.locator('[data-job]').count()
        for sel,t in [('original',20),('proposal',15)]:
            page.click('#rvPicks button:text("Play '+sel+'")')
            page.wait_for_function('t=>{const v=document.querySelector("#rvPlayer");return v.currentTime>=t&&v.currentTime<t+3&&!v.paused}',arg=t)
        shot('proposed')
        page.click('#rvClose')
        assert bounds()==['20','25']
        print('PASS no-send, mobile, model switch, exact body, redaction, audition and reject')
        for path in ['bad','redirect']:
            open_review(path)
            inspect();approve()
            page.wait_for_selector('#rvBack')
            assert 'No usable' in page.inner_text('#rvStatus')
            page.click('#rvClose')
            assert bounds()==['20','25']
        assert len(posts)==3
        open_review('stall')
        inspect();approve()
        page.wait_for_function("document.querySelector('#rvStatus').textContent.startsWith('Request sent')")
        page.wait_for_timeout(400)
        page.click('#rvClose')
        allow.set()
        assert len(posts)==4 and bounds()==['20','25']
        open_review()
        inspect()
        page.evaluate("document.querySelector('#ivIn').value=19")
        approve()
        page.wait_for_selector('#rvBack')
        assert 'Nothing sent' in page.inner_text('#rvStatus') and len(posts)==4
        page.click('#rvClose')
        page.fill('#ivIn','20')
        open_review()
        inspect();approve()
        page.wait_for_selector('#rvPicks article')
        page.evaluate("document.querySelector('#ivOut').value=24")
        page.click('#rvPicks .primary')
        page.wait_for_function("document.querySelector('#rvStatus').textContent.includes('No edit applied')")
        assert bounds()==['20','24']
        page.click('#rvClose')
        page.fill('#ivOut','25')
        print('PASS invalid line, no redirect, no retries, cancelled response, stale send and stale apply')
        open_review()
        inspect()
        page.reload()
        idle()
        assert not page.locator('#reviewDialog').count() and len(posts)==5
        linked=page.locator('#ivSource option').last.get_attribute('value')
        if linked and not page.input_value('#ivSource'):
            page.select_option('#ivSource',linked)
            idle()
        page.set_input_files('#ivFile',video)
        idle()
        page.fill('#ivQuery','motor design')
        page.wait_for_selector('#ivResults [data-range="600-750"]')
        open_review()
        page.click('#rvHistory summary')
        receipts=page.inner_text('#rvLog')
        assert 'synthetic-review' in receipts and 'CANARY' not in receipts and 'TEMP_GRANT' not in receipts
        page.click('#rvClear')
        assert 'No requests' in page.inner_text('#rvLog')
        inspect();approve()
        page.click('#rvPicks .primary')
        page.wait_for_selector('#reviewDialog',state='detached')
        assert bounds()==['15','30'] and not page.locator('[data-job]').count()
        assert 'CANARY_PRIVATE' in page.locator('#ivText textarea').nth(1).input_value()
        if page.is_visible('#ivAck'):
            page.check('#ivAck')
        page.fill('#ivDraftName','Reviewed locally')
        page.click('#ivEdit')
        page.wait_for_selector('#modal',state='hidden')
        page.wait_for_function("document.querySelector('#saveStatus').textContent==='Saved locally'")
        assert page.input_value('#name')=='Reviewed locally'
        page.click('#undo')
        assert page.input_value('#name')!='Reviewed locally'
        page.click('#redo')
        assert page.input_value('#name')=='Reviewed locally'
        assert len(posts)==6 and not errors and not leaks, (len(posts),errors,leaks)
        print('PASS reload revoked consent, receipts cleared, explicit acceptance, original words, local edit, undo/redo, 6 loopback POSTs, 0 external requests')
    except Exception:
        print('Browser errors', errors, 'leaks',leaks,'requests',len(posts))
        print(page.locator('body').inner_text()[-1250:])
        shot('failure')
        raise
    finally:
        allow.set()
        browser.close()
        server.shutdown()
