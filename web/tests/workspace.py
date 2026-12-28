"""Local editor integration. Use a video with audible sound at the start.
CHROMIUM=/path/to/chromium python3 web/tests/workspace.py movie.webm [screens-dir]
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}/'
url = origin + 'docs/studio/'
movie = Path(sys.argv[1]).resolve()
assert movie.is_file()
shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
if shots:
    shots.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                               args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    ctx.add_init_script('window.showSaveFilePicker=undefined')
    ctx.set_default_timeout(80000)
    errors, outside = [], []
    ctx.on('request', lambda r: outside.append(r.url) if r.url.startswith('http') and not r.url.startswith(origin) else None)
    ctx.route('https://**/*', lambda r: r.abort())

    def load():
        tab = ctx.new_page()
        tab.on('pageerror', lambda e: errors.append(str(e)))
        tab.goto(url)
        tab.wait_for_selector('body[data-ready=true]')
        return tab

    page = load()
    click = page.click

    def shot(name):
        if shots:
            page.screenshot(path=shots / (name + '.jpg'), quality=83)

    def saved(tab=page):
        tab.wait_for_selector('#saveStatus:text("Saved locally")')

    def go(name):
        click('[data-page=' + name + ']')
        assert page.get_attribute('body', 'data-page') == name

    def rename(name, tab=page):
        tab.fill('#name', name)
        tab.locator('#name').blur()

    def closed():
        page.wait_for_selector('dialog', state='hidden')

    def set_level(selector, value):
        page.locator(selector).evaluate("""(el,n)=>{
          el.value=n
          for(const action of ['input','change'])el.dispatchEvent(new Event(action,{bubbles:true}))
        }""", value)

    try:
        shot('open')
        click('#projects')
        click('#newProject')
        closed()
        go('media')
        rename('Workshop')
        page.set_input_files('#files', movie)
        page.wait_for_selector('.clip.video')
        saved()
        go('edit')
        click('#next')
        selected = page.get_attribute('.clip.selected', 'data-id')
        go('effects')
        assert page.is_enabled('#fxTracking')
        click('#fxKey')
        assert page.locator('.clip .diamond').count() == 1
        go('audio')
        page.wait_for_selector('.mixerStrip')
        shot('mixer')
        go('color')
        set_level('[data-prop=brightness]', .35)
        page.wait_for_function("""()=>document.querySelector('#histogram').getContext('2d')
            .getImageData(0,0,384,168).data.some(x=>x>45)""")
        click('#compareGrade')
        assert page.get_attribute('#compareGrade', 'aria-pressed') == 'true'
        click('#resetGrade')
        assert float(page.input_value('[data-prop=brightness]')) == 1
        click('#undo')
        assert float(page.input_value('[data-prop=brightness]')) == .35
        shot('color')
        go('cut')
        assert page.inner_text('#clock') == '00:00:00:01'
        assert page.get_attribute('.clip.selected', 'data-id') == selected
        page.wait_for_selector('#sourceTime:text("00:00:00:01")')
        click('#markIn')
        click('#next')
        click('#markOut')
        shot('cut')
        click('#keepMarks')
        assert page.inner_text('#total') == '00:00:00:02'
        page.wait_for_selector('#sourceTime:text("00:00:00:01")')
        go('deliver')
        click('#makeMP4')
        assert 'Blood' in page.inner_text('#encoder')
        click('#cancel')
        go('edit')
        click('#undo')
        assert page.inner_text('#total') != '00:00:00:02'
        click('#redo')
        saved()
        print('PASS all workspaces, synchronized source, primary corrections, range edit, shared history')
        click('#projects')
        page.fill('#pinForm input', 'Version A')
        click('#pinForm button')
        page.wait_for_selector('#homeStatus:text("Version saved")')
        click('#closeHome')
        rename('Second pass')
        click('#duplicate')
        saved()
        assert page.locator('.clip.video').count() == 2
        click('#projects')
        shot('projects')
        page.locator('#versions article', has_text='Version A').locator('button').click()
        closed()
        saved()
        assert page.input_value('#name') == 'Workshop'
        assert page.locator('.clip.video').count() == 1
        click('#projects')
        click('#cloneProject')
        closed()
        saved()
        rename('Independent copy')
        click('#duplicate')
        saved()
        click('#projects')
        page.locator('#projectList article', has_text='Workshop').locator('button').click()
        closed()
        saved()
        page.reload()
        page.wait_for_selector('body[data-ready=true]')
        assert page.input_value('#name') == 'Workshop'
        assert page.locator('.clip.video').count() == 1
        assert page.inner_text('#total') == '00:00:00:02'
        go('cut')
        page.wait_for_selector('#sourceTime:text("00:00:00:01")')
        media_count = page.evaluate("""async()=>{
          const db=await new Promise(resolve=>{const r=indexedDB.open('takeone-v1');r.onsuccess=()=>resolve(r.result)})
          const r=db.transaction('local').objectStore('local').getAllKeys()
          return new Promise(resolve=>{r.onsuccess=()=>{db.close();resolve(r.result.filter(k=>k.startsWith('media/')).length)}})
        }""")
        assert media_count == 1, media_count
        print('PASS project create, checkpoint, restore, duplicate, independent reopen, immutable shared media')
        other = load()
        rename('First writer')
        saved()
        rename('Second writer', other)
        other.wait_for_selector('#saveStatus:text("Unsaved")')
        other.click('#projects')
        other.wait_for_selector('#homeStatus:text("another tab")')
        other.click('#cloneProject')
        other.wait_for_selector('#modal', state='hidden')
        saved(other)
        assert 'copy' in other.input_value('#name')
        other.close()
        print('PASS two-tab stale writer refused, saved independent copy')
        page.set_viewport_size({'width': 360, 'height': 780})
        click('[data-page=edit]')
        page.select_option('#smallPages', 'audio')
        page.wait_for_selector('#trackMixer')
        page.keyboard.press('Escape')
        page.select_option('#smallPages', 'deliver')
        page.wait_for_selector('#batchCuts')
        shot('phone')
        click('#projects')
        page.wait_for_selector('#versions article')
        assert page.locator('#modal').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        assert not errors and not outside, (errors, outside)
        print('PASS mobile sheets, keyboard dismiss, project history and local network boundary')
    except Exception:
        print('ERRORS', errors, outside, page.inner_text('body')[-850:], flush=True)
        shot('failure')
        raise
    finally:
        browser.close()
        server.shutdown()
