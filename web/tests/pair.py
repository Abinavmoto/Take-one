"""Check two in-memory movies, a failed second pass and a cancelled second pass.

Run at the repository root with CHROMIUM=/path/to/chromium python web/tests/pair.py
and optionally supply a parent directory for the two test files.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import mkdtemp
from threading import Thread
import json, os, subprocess, sys
from playwright.sync_api import sync_playwright

out = Path(mkdtemp(prefix='take-one-pair-', dir=sys.argv[1] if len(sys.argv)>1 else None))

class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/docs/studio/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    page.set_default_timeout(120000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url+'workbench.css')
    # Run the production export panel with a tiny isolated project. The saved
    # project is never touched, and no host file handle can be requested.
    page.evaluate("""async()=>{
      const {project,make}=await import('./edit.js')
      const {media}=await import('./media.js')
      const {exportPanel}=await import('./render.js')
      const p=project(false)
      p.name='Drive gear'
      p.tall=true
      p.delivery='both'
      p.tracks[0].clips.push(make('text','One revolution',0,30,{highlight:'One',size:52,color:'#ff6754'}))
      const audio=new AudioBuffer({sampleRate:48000,length:48000,numberOfChannels:1})
      audio.getChannelData(0)[24000]=.5
      media.set('pulse',{audio})
      p.tracks[3].clips.push(make('audio','Timing pulse',0,30,{src:'pulse',max:30}))
      const modal=document.createElement('dialog')
      document.body.replaceChildren(modal)
      const title=(heading,markup)=>{
        modal.innerHTML='<h2>'+heading+'</h2>'+markup
        if(!modal.open)modal.showModal()
      }
      const api={p,modal,title,refresh:()=>{},close:()=>modal.close(),esc:String}
      window.openExport=(delivery,benchmark=false)=>{p.delivery=delivery;exportPanel(api,benchmark)}
      window.fileRequests=0
      window.showSaveFilePicker=()=>{fileRequests++;throw Error('Unexpected file access')}
      window.projectState=()=>JSON.stringify(p)
      window.openExport('both')
    }""")
    initial = page.evaluate('projectState()')
    click = page.click
    def start():
        assert page.input_value('#exportViews') == 'both'
        page.select_option('#size','360')
        click('#run')
        page.wait_for_selector('#done')
    start()
    assert page.locator('#pairFiles a').count()==2, page.inner_text('dialog')
    for key, aspect, dims in [('Wide','wide',(640,360)), ('Tall','vertical',(360,640))]:
        with page.expect_download() as request:
            click('#download'+key)
        assert request.value.suggested_filename == 'Drive gear-'+aspect+'.mp4'
        path = out / request.value.suggested_filename
        request.value.save_as(path)
        streams = json.loads(subprocess.check_output(
            ['ffprobe','-v','error','-show_streams','-of','json',str(path)]))['streams']
        v,a = streams
        assert (v['width'],v['height']) == dims
        assert v['codec_name']=='h264' and v['avg_frame_rate']=='30/1' and int(v['nb_frames'])==30
        assert a['codec_name']=='aac' and a['profile']=='LC' and int(a['sample_rate'])==48000
        assert float(v['duration'])==float(a['duration'])==1
        print('PASS',path,dims,'30 frames, 1 s H.264 + AAC-LC',flush=True)
    click('#done')
    assert page.evaluate('projectState()') == initial
    page.evaluate("openExport('single')")
    assert page.input_value('#exportViews')=='single'
    page.select_option('#exportViews','both')
    assert page.inner_text('#run')=='Render both'
    page.select_option('#exportViews','single')
    assert page.inner_text('#run')=='Render MP4'
    click('#cancel')
    page.evaluate("openExport('both',true)")
    assert not page.locator('#exportViews').count()
    assert page.is_disabled('#size')
    click('#cancel')
    # Cancelling before a file is ready should dismiss the modal entirely.
    page.evaluate("""()=>{
      openExport('both')
      document.getElementById('size').value='360'
      document.getElementById('run').click()
      document.getElementById('cancel').click()
    }""")
    page.wait_for_selector('dialog',state='hidden')
    assert not page.locator('#pairFiles a').count()
    assert page.evaluate('projectState()') == initial
    for failure in ('cancel','error'):
        page.evaluate("""failure=>{
          openExport('both')
          if(failure==='cancel'){
            const watch=new MutationObserver(()=>{
              if(document.querySelector('#progress')?.value>30){
                watch.disconnect()
                document.querySelector('#cancel').click()
              }
            })
            watch.observe(document.querySelector('dialog'),{subtree:true,attributes:true,attributeFilter:['value']})
          }else{
            const Original=Worker
            let runs=0
            window.Worker=class extends Original{
              constructor(...args){
                if(++runs===2)throw Error('test fault')
                super(...args)
              }
            }
          }
        }""",failure)
        start()
        assert not page.locator('#downloadTall').count()
        assert ('cancelled' if failure=='cancel' else 'test fault') in page.inner_text('#info')
        assert page.evaluate("""async()=> (await (await fetch(document.querySelector('#downloadWide').href)).blob()).size>0""")
        click('#done')
        assert page.evaluate('projectState()') == initial
    assert not page.evaluate('fileRequests')
    assert not errors,errors
    print('PASS single view, benchmark, cancellation, fault recovery, project preserved',flush=True)
    browser.close()
server.shutdown()
