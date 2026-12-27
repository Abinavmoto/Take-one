"""Exercise the Create button and both full HD Blood downloads from the UI."""
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import json,os,subprocess,sys
class Local(SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
dest=Path(sys.argv[1]);dest.mkdir(exist_ok=True,parents=True)
url=f'http://127.0.0.1:{server.server_port}/docs/studio/?create=1'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu','--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(160000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    page.fill('#brief','Make a 16-second gearbox explainer. Zoom into the gears, show an exploded view, then the speed ratio. YouTube and X.')
    page.click('#dScriptBox summary')
    page.fill('#dScript','How do you halve a shaft’s speed?\nThe red pinion has 16 teeth.\nThe driven gear has 32 teeth.\nTwo turns in. One turn out.')
    page.click('#buildScenes')
    page.wait_for_selector('#dShot')
    assert page.locator('.dScene').count()==4
    page.locator('.dMotion').nth(1).select_option('zoom')
    page.locator('.dMotion').nth(2).select_option('explode')
    for i,word in enumerate(['halve','16 teeth','32 teeth','One turn']):
        page.locator('.dKey').nth(i).fill(word)
    page.click('#applyPlan')
    assert page.inner_text('#total')=='00:00:16:00'
    page.click('#export')
    assert page.input_value('#exportViews')=='both' and page.input_value('#encoder')=='balanced' and page.input_value('#size')=='1080'
    page.click('#run')
    print('Rendering',flush=True)
    for control,filename,dims in [('downloadWide','Gear-Ratio-YouTube.mp4',(1920,1080)),('downloadTall','Gear-Ratio-X.mp4',(1080,1920))]:
        page.wait_for_selector('#'+control+', #done',timeout=3600000)
        print(page.inner_text('#modal'),flush=True)
        with page.expect_download() as job:page.click('#'+control)
        path=dest/filename
        job.value.save_as(path)
        data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)]))['streams']
        v=data[0]
        assert (v['width'],v['height'])==dims and v['codec_name']=='h264' and int(v['nb_frames'])==480 and float(v['duration'])==16
        print(path,path.stat().st_size,flush=True)
    assert not errors,errors
    browser.close()
for p in dest.glob('Gear-Ratio-*.mp4'):
    subprocess.check_call(['ffmpeg','-nostdin','-v','error','-xerror','-threads','2','-i',str(p),'-f','null','-'])
print('PASS',flush=True)
