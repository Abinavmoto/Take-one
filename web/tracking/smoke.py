"""From repository root, run CHROMIUM=/path/to/chromium python3 web/tracking/smoke.py."""
import os
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

with ThreadingHTTPServer(('127.0.0.1',0),Local) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.set_default_timeout(30000)
    page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/workbench.css')
    page.evaluate(r"""async ()=>{
        document.body.innerHTML='<dialog></dialog>'
        const {trackPanel}=await import('./track-panel.js')
        const {ingest}=await import('./media.js')
        const {project,make}=await import('./edit.js')
        const canvas=document.createElement('canvas')
        canvas.width=192;canvas.height=108
        const ctx=canvas.getContext('2d')
        const draw=(x,cut)=>{
          ctx.fillStyle=cut?'#eee':'#222';ctx.fillRect(0,0,192,108)
          ctx.fillStyle=cut?'#444':'#ddd';ctx.fillRect(x-18,40,36,28)
          ctx.fillStyle='#f44';ctx.fillRect(x-12,48,24,12)
        }
        draw(48,false)
        const stream=canvas.captureStream(30)
        const encoder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
        const chunks=[]
        const recorded=new Promise((resolve,reject)=>{
          encoder.onstop=resolve
          encoder.ondataavailable=e=>chunks.push(e.data)
          encoder.onerror=reject
        })
        encoder.start()
        for(let i=0;i<42;i++){
          draw(i<21?48+i:142,i>=21)
          await new Promise(resolve=>setTimeout(resolve,40))
        }
        encoder.stop()
        await recorded
        stream.getTracks().forEach(t=>t.stop())
        const a=await ingest(new File(chunks,'test.webm',{type:'video/webm'}))
        window.lengthFrames=a.len-6
        const p=project(false)
        const c=make('video','Test',15,lengthFrames,{off:4,src:a.id,fit:'contain',max:a.len})
        p.tracks[2].clips.push(c)
        const modal=document.querySelector('dialog')
        window.app={p,selected:c,modal,notify:()=>{},close:()=>modal.close(),
            title:(title,html)=>{modal.innerHTML=html;modal.showModal()},
            commit:fn=>fn()}
        window.showTracking=()=>trackPanel(window.app)
        window.showTracking()
    }""")
    page.wait_for_selector('[data-start]:enabled')
    canvas=page.locator('canvas')
    box=canvas.bounding_box()
    page.mouse.move(box['x']+.18*box['width'],box['y']+.37*box['height'])
    page.mouse.down()
    page.mouse.move(box['x']+.37*box['width'],box['y']+.63*box['height'])
    page.mouse.up()
    assert page.locator('[data-target]').inner_text()=='Manual region'
    page.locator('[data-start]').click()
    page.wait_for_selector('[data-clear]:visible')
    track=page.evaluate('app.selected.tracking')
    assert track['path'][0]['at']==4 and track['path'][-1]['at']==page.evaluate('lengthFrames+3')
    assert track['path'][0]['confidence']==1 and track['path'][-1]['confidence']==0,track
    assert len(track['cuts'])==1,track
    print('Manual',page.locator('[data-report]').inner_text())
    page.locator('input').fill('1.5')
    page.locator('input').dispatch_event('change')
    assert page.evaluate('app.selected.tracking.zoom===1.5&&app.selected.fit==="cover"')
    page.locator('[data-clear]').click()
    assert page.evaluate('!app.selected.tracking&&app.selected.fit==="contain"')
    page.evaluate('window.VideoDecoder=undefined;showTracking()')
    page.wait_for_selector('[data-start]:enabled')
    page.locator('[data-start]').click()
    page.wait_for_selector('[data-split]:visible')
    assert page.evaluate('app.selected.tracking.path.at(-1).confidence>.5')
    print('Auto, seek fallback',page.locator('[data-report]').inner_text())
    page.locator('[data-split]').click()
    assert page.evaluate("""()=>{
        const [a,b]=app.p.tracks[2].clips
        return a.start+a.len===b.start&&a.off+a.len===b.off&&a.len+b.len===lengthFrames
    }""")
    page.evaluate('showTracking()')
    page.wait_for_selector('[data-start]:enabled')
    page.evaluate("""()=>{
      document.querySelector('[data-start]').click()
      document.querySelector('[data-cancel]').click()
    }""")
    page.wait_for_timeout(120)
    assert page.evaluate('!app.modal.open&&app.selected.tracking.path[0].at===4')
    assert not errors,errors
    browser.close()
    server.shutdown()
    print('Tracking panel passed.')
