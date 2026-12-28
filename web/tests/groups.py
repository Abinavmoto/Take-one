"""Studio grouping, animation, dual layout and persistence. Needs Playwright, FFmpeg and CHROMIUM."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
from threading import Thread

from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


fixture = subprocess.check_output([
    'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=384x128:r=30:d=1',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-f', 'webm', 'pipe:1'
])
root = Path(__file__).resolve().parents[2] / 'docs'
handler = partial(Local, directory=root)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1440, 'height': 920})
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(90000)
    url = f'http://127.0.0.1:{server.server_port}/studio/'
    page.goto(url + 'workbench.css')
    page.set_content('<input type="file">')
    page.locator('input').set_input_files(dict(name='blue.webm', mimeType='video/webm', buffer=fixture))
    page.evaluate("""async()=>{
      const {ingest,save}=await import('./media.js')
      const {make,project}=await import('./edit.js')
      const a=await ingest(document.querySelector('input').files[0],'blue.webm',1)
      const p=project(false)
      const video=make('video','Camera',0,24,{off:4,max:30,src:a.id})
      p.tracks[2].clips.push(video)
      p.tracks[0].clips.push(make('text','Shared caption',0,24,{size:48,y:25,color:'#ffffff'}))
      await save(p,{selected:video.id})
    }""")
    page.goto(url, wait_until='commit')
    page.wait_for_selector('body[data-ready=true]')
    click, locate = page.click, page.locator
    ratio = locate('#ratio')
    fit = locate('[data-prop=fit]')
    x = locate('[data-prop=x]')
    click('.clip.video')
    assert fit.input_value() == 'contain'
    ratio.select_option('tall')
    fit.select_option('cover')
    click('#key')
    x.fill('10')
    ratio.select_option('wide')
    assert fit.input_value() == 'contain' and float(x.input_value()) == 0
    assert locate('.diamond').count() == 0
    ratio.select_option('tall')
    assert fit.input_value() == 'cover' and float(x.input_value()) == 10
    assert locate('.diamond').count() == 1
    click('#group')
    assert locate('[data-member]:checked').count() == 1
    click('#saveGroup')
    assert locate('.clip.selected[data-group]').count() == 2

    def starts():
        return locate('.clip').evaluate_all("clips=>clips.map(c=>parseFloat(c.style.left))")

    box = locate('.clip.video').bounding_box()
    page.mouse.move(box['x'] + box['width']/2, box['y'] + 15)
    page.mouse.down()
    page.mouse.move(box['x'] + box['width']*0.625, box['y'] + 15, steps=3)
    page.mouse.up()
    assert starts()[0] == starts()[1] > 0
    click('#undo')
    assert starts() == [0, 0]
    click('#redo')
    assert starts()[0] == starts()[1] > 0
    click('.clip.video')
    click('#split')
    assert locate('.clip').count() == 4 and locate('.clip.selected').count() == 2
    click('#duplicate')
    assert locate('.clip').count() == 6
    click('#delete')
    assert locate('.clip').count() == 4
    click('#undo')
    click('#rippleDelete')
    assert locate('.clip').count() == 4
    click('#group')
    click('#ungroup')
    assert locate('.clip[data-group]').count() == 2
    click('#undo')
    assert locate('.clip[data-group]').count() == 4
    page.wait_for_function("document.querySelector('#saveStatus').textContent==='Saved locally'")
    page.reload(wait_until='commit')
    page.wait_for_selector('body[data-ready=true]')
    assert ratio.input_value() == 'tall' and locate('.clip[data-group]').count() == 4
    locate('.clip.video').last.click()
    assert fit.input_value() == 'cover' and float(x.input_value()) == 10
    ratio.select_option('wide')
    assert fit.input_value() == 'contain' and float(x.input_value()) == 0
    # Match paired export's two passes with a real decoder and Blood encoder.
    colors = page.evaluate("""async()=>{
      const {readProject}=await import('./projects.js')
      const {changeView}=await import('./interview-store.js')
      const {render}=await import('./render.js')
      const {p}=await readProject(),samples=[]
      for(const tall of [false,true]){
        const copy=structuredClone(p)
        changeView(copy,tall)
        const result=await render(copy,{short:360,mode:'balanced',onFrame:(canvas,i)=>{
          if(i===18)samples.push(canvas.getContext('2d').getImageData(canvas.width/2,35,1,1).data[2])
        }})
        if(!result.blob?.size||result.frames!==27)throw Error('Incomplete grouped export')
      }
      return samples
    }""")
    assert colors[0] < 40 and colors[1] > 180, colors
    assert not errors, errors
    browser.close()
    server.shutdown()
    print('PASS grouped edits, undo, reload, independent keyframes and both Blood export layouts')
