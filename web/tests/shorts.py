"""Exercise the user workflow with a local 12-20 s video and ≥10 s mic WAV.
Fixture subtitles and duplicated camera footage exercise timing only.
CHROMIUM=... python web/tests/shorts.py /tmp/test path/to/sample.webm path/to/mic.wav
"""
from pathlib import Path
import os,sys,json
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
class Files(SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Files)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
dest,video,mic=map(Path,sys.argv[1:])
dest.mkdir(exist_ok=True,parents=True)
srt=b"""1
00:00:00,000 --> 00:00:02,000
How do you add two numbers?

2
00:00:02,000 --> 00:00:02,300
Um

3
00:00:02,400 --> 00:00:05,500
Start with the keys.

4
00:00:05,600 --> 00:00:08,000
Watch the mechanism.
"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu','--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':1360,'height':840})
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print(m.type,m.text[:100],flush=True))
    def shot(name):
        page.screenshot(path=dest/(name+'.jpg'),quality=82)
    def upload(id,file):
        page.locator('#'+id).set_input_files(file)
        page.wait_for_selector('#shortForm:enabled')
        print(id,page.inner_text('#cutStatus'),flush=True)
    def check():
        assert not errors,errors
        assert page.evaluate("document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth+1")
    click=page.click
    try:
        page.goto(url+'?shorts=1')
        page.wait_for_selector('#shortForm')
        check()
        upload('primaryAssetFile',video)
        upload('cutSrt',dict(name='test.srt',mimeType='text/plain',buffer=srt))
        assert page.locator('.picks button').count()==1
        click('#cutResults summary')
        page.check('[data-filler]')
        shot('talk-editor')
        page.select_option('#shortFormat','both')
        click('#shortBuild')
        page.wait_for_selector('#modal',state='hidden')
        assert page.locator('.clip.text[title="Um"]').count()==0
        assert page.locator('.clip.video').count()==2
        assert page.locator('#total').inner_text()=='00:00:07:21'
        click('#export')
        assert page.input_value('#exportViews')=='both'
        click('#cancel')
        click('#undo')
        assert page.locator('.clip.video').count()==0
        click('#redo')
        click('#shorts')
        click('#lastHighlights')
        page.wait_for_selector('.picks button')
        assert page.locator('.picks button').count()==1
        page.select_option('#cutLanguage','')
        click('[data-tab=demo]')
        upload('camAssetFile',video)
        upload('micAssetFile',mic)
        page.fill('#camOffset','0.1')
        page.fill('#micOffset','-0.1')
        page.fill('#cutIn','0')
        page.fill('#cutOut','3')
        page.locator('#shortForm section:nth-child(2) details:last-child summary').click()
        page.fill('#shortTitle','How the keypad works')
        page.fill('#signature','Local edit')
        upload('cutawaysFile',video)
        page.locator('#shortForm section:nth-child(2) details:last-child summary').click()
        page.check('#autoFollow')
        check()
        shot('short-editor')
        click('#shortBuild')
        page.wait_for_selector('#modal',state='hidden')
        page.wait_for_function("document.getElementById('saveStatus').textContent==='Saved locally'")
        page.reload()
        page.wait_for_selector('body[data-ready=true]')
        assert page.locator('.clip.video').count()==3
        assert page.locator('.clip.audio').count()==1
        assert page.locator('#ratio').input_value()=='wide'
        info=page.evaluate("""async()=>{
          const {restore}=await import('./media.js')
          const {render}=await import('./render.js')
          const p=await restore()
          const lanes=Object.fromEntries(p.tracks.map(t=>[t.name,t.clips[0]]))
          const result=await render(p,{short:360,mode:'balanced'})
          return {start:lanes.Webcam.start,mic:lanes.Microphone.off,muted:lanes.Screen.volume,frames:result.frames,
            path:lanes.Screen.tracking.path.length,bytes:result.bytes,sequential:result.sequentialFrames}
        }""")
        print(json.dumps(info),flush=True)
        assert info['frames']==90 and info['start']==3 and info['mic']==3 and info['muted']==0 and info['path']>1 and info['bytes']>10000
        page.goto(url+'?shorts=1')
        page.wait_for_selector('#shortForm')
        page.set_viewport_size(dict(width=390,height=820))
        check()
        shot('short-mobile')
        click('#cutCancel')
        assert not errors,errors
        print('PASS',flush=True)
    except Exception as e:
        print(str(e),errors,flush=True)
        shot('short-error')
        raise
    finally:
        b.close()
