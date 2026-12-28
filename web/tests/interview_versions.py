"""Local Playwright regression for review lists, relink and revision history.
CHROMIUM=/path/to/chromium python3 web/tests/interview_versions.py /tmp/two.webm
Use a local, browser-readable recording over 61 min. Synthetic SRT, no model.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import os, sys

class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def stamp(t):
    return f'{t//3600:02}:{t//60%60:02}:{t%60:02},000'

lines=['Why did the rocket fail?', 'The engine design failed because the motor was too hot.',
       'We tested a new cooling system.', 'But it only works with a different fuel.',
       'We learned to test first.', 'It was difficult but I did not give up.',
       'Never stop trying.', 'We built a new machine.', 'The problem was fixed.']
srt='\n\n'.join(f'{i+1}\n{stamp(3588+i*5)} --> {stamp(3593+i*5)}\n{line}' for i,line in enumerate(lines))
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/?interview=1'
video=Path(sys.argv[1]).resolve()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    p=browser.new_page(viewport={'width':1340,'height':900})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:d.accept())
    p.set_default_timeout(240000)
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('http://127.0.0.1:', 'blob:','data:')) else r.abort())
    def idle(): p.wait_for_selector('#ivFile:enabled',state='attached')
    def count(): return p.locator('#ivDrafts [data-job]').count()
    def saved(): p.wait_for_function("document.querySelector('#saveStatus').textContent==='Saved locally'")
    def open_index(reload=False):
        if reload:
            p.goto(url)
        else:
            p.click('#interviewsButton')
        idle()
        if not p.input_value('#ivSource'):
            p.select_option('#ivSource',digest)
            idle()
    def action(selector):
        p.click(selector)
        idle()
    try:
        p.goto(url)
        idle()
        p.set_input_files('#ivFile',video)
        idle()
        digest=p.input_value('#ivSource')
        assert digest.startswith('tree4m-')
        p.set_input_files('#ivSrt',dict(name='talk.srt',mimeType='text/plain',buffer=srt.encode()))
        idle()
        assert '9 lines' in p.inner_text('#ivCoverage')
        hit='[data-range="107640-108990"]'
        p.click(hit+'[data-theme="motivation"]')
        action('#ivKeep')
        assert p.locator(hit).count()==1
        p.click(hit+'[data-theme="engineering"]')
        action('#ivReject')
        assert p.locator(hit).count()==0 and count()==0
        p.fill('#ivQuery','new cooling system')
        p.wait_for_selector('[data-range="107940-108090"]')
        assert 'qualification' in p.inner_text('#ivRisks')
        for i,phrase in enumerate(['new cooling system','learned to test','stop trying','new machine','problem was fixed']):
            p.fill('#ivQuery',phrase)
            p.wait_for_selector('#ivResults [data-range]')
            p.fill('#ivDraftName','Edit '+str(i+1))
            if p.is_visible('#ivAck'): p.check('#ivAck')
            action('#ivSave')
            assert count()==i+1
        print('PASS two independent theme decisions and five named drafts',flush=True)

        # Reload while the recording is only in the in-memory media bin.
        # Neither transcript, decisions nor drafts requires a cached movie.
        open_index(reload=True)
        assert count()==5
        p.click('#ivKept')
        assert p.locator(hit+'[data-theme="motivation"]').count()==1
        p.click('#ivPassed')
        assert p.locator(hit+'[data-theme="engineering"]').count()==1
        action('#ivReset')
        assert p.inner_text('#ivPassed').endswith('0') and p.inner_text('#ivKept').endswith('1')
        p.click('#ivJump')
        assert p.locator('[data-open-draft]').first.is_disabled()
        p.set_input_files('#ivFile',dict(name=video.name,mimeType='video/webm',buffer=b'wrong video bytes'))
        idle()
        assert 'does not match' in p.inner_text('#ivStatus') and count()==5
        p.set_input_files('#ivFile',video)
        idle()
        assert p.input_value('#ivSource')==digest and count()==5
        assert 'Verified source' in p.inner_text('#ivCoverage')
        print('PASS reload, review list restore and source verification on relink',flush=True)

        original=p.locator('[data-draft]').filter(has_text='Edit 1')
        key=original.get_attribute('data-draft')
        row=p.locator(f'[data-draft="{key}"]')
        row.locator('summary').click()
        row.locator('[data-copy-name]').fill('Variant B')
        row.locator('[data-copy]').click()
        idle()
        assert count()==6 and p.locator('[data-draft]').filter(has_text='Variant B').count()==1
        row.locator('[data-job]').check()
        row.locator('[data-open-draft]').click()
        p.wait_for_selector('#modal',state='hidden')
        assert p.input_value('#name')=='Edit 1'
        saved()
        p.fill('#name','Version two')
        p.locator('#name').press('Tab')
        saved()
        print('PASS named alternative, timeline edit and local autosave',flush=True)
        open_index()
        p.click('#ivJump')
        assert 'Version two' in row.inner_text()
        assert not row.locator('[data-job]').is_checked()
        assert p.locator('[data-draft]').filter(has_text='Variant B').count()==1
        row.locator('summary').click()
        row.locator('[data-restore-version="1"]').wait_for()
        for width in [360,390,1340]:
            p.set_viewport_size({'width':width,'height':880})
            assert p.evaluate("document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth+1")
        row.locator('[data-restore-version="1"]').click()
        p.wait_for_selector('#modal',state='hidden')
        saved()
        assert p.input_value('#name')=='Edit 1'
        open_index()
        p.click('#ivJump')
        assert count()==6 and 'Edit 1' in row.inner_text()
        assert not row.locator('[data-job]').is_checked()
        row.locator('summary').click()
        row.locator('[data-history]').get_by_text('Version two',exact=False).first.wait_for()
        assert p.locator('[data-draft]').filter(has_text='Variant B').count()==1
        assert not errors,errors
        print('PASS independent alternative, revise, version restore, review reset and mobile layout',flush=True)
        for n in range(2,6):
            current=p.locator('[data-draft]').filter(has_text='Edit '+str(n))
            current.locator('[data-open-draft]').click()
            p.wait_for_selector('#modal',state='hidden')
            assert p.input_value('#name')=='Edit '+str(n)
            p.fill('#name','Revision '+str(n))
            p.locator('#name').blur()
            p.click('[data-page=cut]')
            p.wait_for_selector('#sourceTime')
            p.wait_for_function("document.querySelector('#sourceTime').textContent.startsWith('01:00:')")
            saved()
            open_index()
            p.click('#ivJump')
        open_index(reload=True)
        assert count()==6
        for name in ['Edit 1','Variant B',*[f'Revision {n}' for n in range(2,6)]]:
            assert p.locator('[data-draft]').filter(has_text=name).count()==1
        assert not errors,errors
        print('PASS five separate revisions, original source time and reload of all six timelines',flush=True)
    except Exception:
        print('status',p.locator('#ivStatus').all_text_contents(),p.locator('#saveStatus').all_text_contents(),errors,flush=True)
        raise
    finally:
        browser.close()
        server.shutdown()
