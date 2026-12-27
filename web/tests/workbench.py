"""Exercise the actual editor using a local server and disposable browser profile."""
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,sys,subprocess,json
out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
URL=f'http://127.0.0.1:{server.server_port}/docs/studio/'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':1440,'height':920})
    page.set_default_timeout(60000)
    errors=[]
    def error(e):
        print('ERROR',e,flush=True)
        errors.append(str(e))
    page.on('pageerror',error)
    page.on('console',lambda m:print(m.type,m.text[:140],flush=True))
    page.add_init_script('window.showSaveFilePicker=undefined')
    page.goto(URL)
    page.wait_for_selector('body[data-ready=true]')
    print('ready,compact support',page.evaluate("""async()=> self.VideoEncoder &&
        (await VideoEncoder.isConfigSupported({codec:'avc1.42002a',width:1920,height:1080,framerate:30,bitrate:18000000,latencyMode:'realtime',avc:{format:'avc'}})).supported"""),flush=True)
    page.screenshot(path=out/'studio.png')
    click=page.click
    def count():return page.locator('.clip').count()
    assert count()==5
    click('#next');click('#split')
    assert count()==6
    click('#undo');assert count()==5
    click('#redo');assert count()==6
    click('#undo')
    page.select_option('#ratio','tall')
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_timeout(500)
    page.screenshot(path=out/'phone.png')
    assert page.evaluate("document.body.scrollWidth<=390 && document.querySelector('#export').getBoundingClientRect().right<=391")
    page.set_viewport_size({'width':1280,'height':740})
    page.select_option('#ratio','wide')
    click('#text')
    page.fill('textarea','This is a <test> caption')
    page.locator('textarea').blur()
    page.fill('[data-prop="highlight"]','test')
    click('#key')
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    page.reload()
    page.wait_for_selector('body[data-ready=true]')
    assert count()==6
    assert page.get_by_text('This is a <test> caption',exact=True).count()>=1
    click('#file');click('#blank');click('#replace');assert count()==0
    page.set_input_files('#files',[{'name':'example.obj','mimeType':'text/plain','buffer':b'v 0 1 1\nv 1 0 1\nv 0 0 0\nf 1 2 3\n'}])
    page.wait_for_selector('.clip.model')
    page.set_input_files('#files',[{'name':'sub.srt','mimeType':'text/plain','buffer':b'1\n00:00:00,000 --> 00:00:00,500\nShort caption\n'}])
    page.wait_for_selector('.clip.text')
    page.locator('.clip.model').click(position={'x':20,'y':15})
    page.fill('#length','0.5');page.locator('#length').blur()
    assert page.text_content('#total')=='00:00:00:15'
    click('#export')
    page.select_option('#size','360')
    click('#run')
    page.wait_for_selector('#download')
    with page.expect_download() as ev: click('#download')
    file=out/'obj.mp4'
    ev.value.save_as(file)
    click('#done')
    probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(file)]))['streams'][0]
    assert (probe['width'],probe['height'],int(probe['nb_frames']))==(640,360,15)
    click('#export');page.select_option('#size','1080')
    # Cancel after the first frame reaches the encoder. A separate remote
    # click on this tiny movie could arrive after the file is already closed.
    page.evaluate("""()=>{
        document.getElementById('run').click()
        const bar=document.getElementById('progress')
        const observer=new MutationObserver(()=>{
            if(!bar.value)return
            observer.disconnect()
            window.cancelledAt=bar.value
            document.querySelector('#modal #cancel').click()
        })
        observer.observe(bar,{attributes:true,attributeFilter:['value']})
    }""")
    try:
        page.wait_for_selector('dialog',state='hidden',timeout=30000)
    except Exception:
        print(page.locator('dialog').inner_text(),page.evaluate('window.cancelledAt'))
        raise
    assert page.evaluate('window.cancelledAt')==1
    assert not errors,errors
    print('PASS edit, undo/redo, ratio, caption keys, restore, new, OBJ, SRT, MP4, cancel')
    b.close()
