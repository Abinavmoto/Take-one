"""Create from brief, revise, restore a saved edit and try narrow viewports."""
from pathlib import Path
import base64,os,sys
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
class Files(SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Files)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
dest=Path(sys.argv[1]);dest.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu','--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(100000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda msg:print(msg.type,msg.text[:180],flush=True))
    click=page.click
    session=page.context.new_cdp_session(page)
    def shot(name):
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(350)
        page.screenshot(path=dest/(name+'.png'))
        if os.environ.get("SITE_SHOTS") and page.viewport_size['width']==1440:
            data=session.send("Page.captureScreenshot",dict(format="webp",quality=91,clip=dict(x=0,y=0,width=1440,height=900,scale=2)))
            (dest/(name+'.webp')).write_bytes(base64.b64decode(data['data']))
    def check():
        assert not errors,errors
        assert page.evaluate('()=>{const m=document.querySelector("#modal");return m.clientWidth>=m.scrollWidth-1}')
    page.goto(url+'?create=1')
    page.wait_for_selector('#buildScenes')
    shot('create');check()
    click('#buildScenes');page.wait_for_selector('.dScene')
    assert page.locator('.dScene').count()==12
    assert page.inner_text('#dCount')=='12 shots · 60 s'
    shot('storyboard');check()
    click('#showTall')
    page.wait_for_function("document.querySelector('#dShot').height===640")
    click('.dDown')
    click('#addScene')
    assert page.locator('.dScene').count()==13
    click('.dRemove')
    page.locator('.dLineText').first.fill('The input pinion')
    click('#applyPlan')
    assert page.inner_text('#total')=='00:01:00:00'
    assert page.locator('.clip.model').count()==12
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    shot('created')
    click('#export')
    assert page.input_value('#exportViews')=='both'
    click('#cancel');click('#undo')
    assert page.locator('.clip').count()==0
    click('#redo')
    assert page.locator('.clip.model').count()==12
    print('PASS 60 s gear, shots, keyframes, both, undo and redo',flush=True)
    click('#createAI')
    click('[data-example="1"]')
    assert page.input_value('#format')=='tall' and page.input_value('#seconds')=='30'
    click('#buildScenes');click('#applyPlan')
    assert page.inner_text('#total')=='00:00:30:00' and page.input_value('#ratio')=='tall'
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    page.goto(url)
    page.wait_for_selector('body[data-ready=true]')
    click('#file');click('#restoreDraft')
    assert page.inner_text('#total')=='00:01:00:00'
    assert page.get_by_text('The input pinion',exact=True).count()>=1
    print('PASS revision, restore after reload',flush=True)
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate("document.querySelector('#export').getBoundingClientRect().right<=390")
    click('#createAI')
    click('[data-example="2"]')
    shot('phone');check()
    click('#buildScenes')
    page.wait_for_selector('#dShot');shot('mobile-board');check()
    click('#applyPlan')
    assert page.inner_text('#total')=='00:00:15:00'
    assert not errors,errors
    print('PASS mobile create, review and apply',flush=True)
    b.close()
