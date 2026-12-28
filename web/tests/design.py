"""Exercise design, edit, storage, camera animation, export and the UI tour."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import base64,os,sys,json
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
dest=Path(sys.argv[1]);dest.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(95000)
    events=[]
    def record(e):
        print('ERROR',e,flush=True)
        events.append(str(e))
    page.on('pageerror',record)
    page.on('requestfailed',lambda r:print('NETWORK',r.url[:160],flush=True))
    page.on('console',lambda m:print(m.type,m.text[:160],flush=True))
    session=page.context.new_cdp_session(page)
    def capture(name):
        page.evaluate('document.fonts.ready')
        page.wait_for_timeout(350)
        page.screenshot(path=dest/(name+'.png'))
        if os.getenv('SITE_SHOTS')=='1':
            im=session.send('Page.captureScreenshot',{'format':'webp','quality':93,'clip':{'x':0,'y':0,'width':1440,'height':900,'scale':2}})
            (dest/(name+'.webp')).write_bytes(base64.b64decode(im['data']))
    def ready():
        page.wait_for_selector('body[data-ready=true]')
    def modelReady():
        page.wait_for_selector('#place:enabled')
    click=page.click
    page.add_init_script('window.showSaveFilePicker=undefined')
    page.goto(url+'../../')
    for name in ['create','storyboard','lesson','wide','text','tall','design']:
        click('[data-view='+name+']')
        assert page.get_attribute('#preview img','src').endswith(name+'.webp')
        page.locator('#preview img').evaluate('el=>el.decode()')
    click('#launch')
    ready();modelReady()
    assert page.locator('.partLine').count()==6
    capture('design')
    print('design ready',page.inner_text('#dInfo'),flush=True)
    page.select_option('#presets','blank');modelReady()
    click('[data-new=lathe]');modelReady()
    click('#dSolo');capture('sketch')
    click('.addPoint');modelReady()
    click('.removePoint');modelReady()
    page.fill('[data-attr=copies]','4')
    page.fill('[data-attr=pitch]','50')
    page.locator('[data-attr=pitch]').blur()
    modelReady();click('#dSolo')
    click('#dDuplicate');modelReady()
    assert page.locator('.partLine').count()==3
    click('#dUndo');modelReady()
    assert page.locator('.partLine').count()==2
    page.select_option('#presets','drive');modelReady()
    page.fill('[data-attr=teeth]','36');page.locator('[data-attr=teeth]').blur();modelReady()
    page.fill('[data-attr=spin]','0.35')
    page.locator('[data-attr=spin]').blur()
    click('#dExplode')
    assert page.get_attribute('#dExplode','aria-pressed')=='true'
    modelReady()
    with page.expect_download() as requested:
        click('#saveObj')
    requested.value.save_as(dest/'assembly.obj')
    assert (dest/'assembly.obj').read_text().count('\no ')==6
    click('#place');page.wait_for_selector('#designAction')
    assert page.locator('.clip.model').count()==1
    capture('animation')
    click('#after')
    click('#designAction');modelReady()
    assert page.get_attribute('#dExplode','aria-pressed')=='true'
    click('#dExplode')
    page.check('#useCamera')
    click('#place')
    click('#designAction');modelReady()
    assert page.get_attribute('#dExplode','aria-pressed')=='false'
    click('#dCancel')
    click('#designAction');modelReady()
    assert page.input_value('[data-attr=teeth]')=='36'
    assert float(page.input_value('[data-attr=spin]'))==.35
    click('[data-visible="1"]');modelReady();click('#place')
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    page.goto(url)
    ready()
    page.locator('.clip.model',has_text='Drive gear').first.click()
    click('#designAction');modelReady()
    assert page.input_value('[data-attr=teeth]')=='36'
    assert float(page.input_value('[data-attr=spin]'))==.35
    assert '5 parts' in page.inner_text('#dInfo')
    click('#dCancel')
    print('OBJ export, motion keys, insertion and restore passed',flush=True)
    click('#file');click('#benchmark')
    assert page.input_value('#benchLength')=='60' and page.input_value('#size')=='1080'
    page.select_option('#benchLength','1')
    click('#run')
    page.wait_for_selector('#benchReport',timeout=150000)
    with page.expect_download() as requested:
        click('#benchReport')
    result=json.loads(requested.value.path().read_text())
    assert result['frames']==30 and result['height']==1080 and result['audio']=='AAC-LC' and result['fps']>0
    click('#done')
    assert page.locator('.clip.model').count()==1
    print('PASS isolated benchmark, JSON report and project preserved',flush=True)
    click('#file');click('#gear');click('#replace')
    assert page.inner_text('#total')=='00:01:00:00' and page.locator('.clip.model').count()==12
    page.locator('.clip.model').nth(7).click()
    capture('lesson')
    click('#transcribe')
    page.wait_for_selector('#cancelTranscribe')
    click('#cancelTranscribe')
    click('#export')
    assert page.input_value('#encoder')=='balanced'
    capture('deliver')
    click('#cancel')
    page.set_viewport_size({'width':390,'height':844})
    click('#toggleBin');click('#design');modelReady()
    capture('mobile-design')
    assert page.evaluate("document.querySelector('#place').getBoundingClientRect().right<=390")
    assert not events,events
    print('PASS',flush=True)
    b.close()
