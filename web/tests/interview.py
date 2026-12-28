"""Playwright integration with real file selection, IndexedDB, OPFS, Blood
and a two-hour local WebM. The SRT is synthetic and tests timing only.
CHROMIUM=/path/to/chromium python3 web/tests/interview.py /tmp/two.webm
"""
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import base64, json, os, subprocess, sys, tempfile
import numpy as np
from threading import Thread
from playwright.sync_api import sync_playwright

class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def stamp(t):
    return f'{t//3600:02}:{t//60%60:02}:{t%60:02},000'

server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/'
video=Path(sys.argv[1]).resolve()
lines=['Why did the rocket fail?', 'The engine design failed because the motor was too hot.',
       'We tested a new cooling system.', 'But it only works with a different fuel.',
       'We learned to test first.', 'It was difficult but I did not give up.',
       'Never stop trying.', 'We built a new machine.', 'The problem was fixed.']
srt='\n\n'.join(f'{i+1}\n{stamp(3588+i*5)} --> {stamp(3593+i*5)}\n{line}' for i,line in enumerate(lines))
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    p=b.new_page(viewport={'width':1340,'height':900})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(90000)
    def ready():
        p.wait_for_selector('#ivFile:enabled',state='attached')
    def shot():
        print('status',p.locator('#ivStatus').all_text_contents(),errors,flush=True)
    try:
        p.goto(url+'?shorts=1')
        p.click('#indexInterview')
        ready()
        p.set_input_files('#ivFile',video)
        ready()
        p.set_input_files('#ivSrt',dict(name='talk.srt',mimeType='text/plain',buffer=srt.encode()))
        ready()
        shot()
        p.wait_for_selector('[data-range="107640-108990"]')
        assert p.locator('.ivColumns h3').count()==2
        for w in [390,1340]:
            p.set_viewport_size({'width':w,'height':880})
            assert p.evaluate("document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth+1")
        p.fill('#ivQuery','new cooling system')
        p.wait_for_selector('[data-range="107940-108090"]')
        p.fill('.ivLine textarea','We tested an improved cooling system.')
        p.locator('.ivLine textarea').press('Tab')
        p.wait_for_function("document.getElementById('ivStatus').textContent.includes('Correction saved')")
        p.fill('#ivQuery','')
        p.wait_for_selector('[data-range="107640-108990"]')
        p.click('#ivEdit')
        p.wait_for_selector('#modal',state='hidden')
        p.wait_for_function("document.getElementById('saveStatus').textContent==='Saved locally'")
        assert p.inner_text('#total')=='00:00:45:00'
        assert p.locator('.clip.text[title*="improved"]').count()==1
        p.fill('#name','Reviewed cross-hour answer')
        p.locator('#name').press('Tab')
        p.wait_for_function("document.getElementById('saveStatus').textContent==='Saved locally'")
        p.goto(url+'?interview=1')
        ready()
        assert p.locator('#ivDrafts [data-job]').count()==1
        assert 'Reviewed cross-hour' in p.text_content('#ivDrafts')
        p.fill('#ivQuery','improved')
        p.wait_for_selector('[data-range="107940-108090"]')
        print('PASS cross-hour edit, correction and reload',flush=True)
        # Five short cuts in different source positions. Keep durations tiny
        # to test actual native file writes in both orientations on CPU.
        for i in range(5):
            start=3601.5+i*.3
            p.fill('#ivIn',str(start))
            p.fill('#ivOut',str(start+.2))
            p.click('#ivSave')
            ready()
        assert p.locator('#ivDrafts [data-job]').count()==6
        p.evaluate('window.showDirectoryPicker=async()=>navigator.storage.getDirectory()')
        for check in p.locator('#ivDrafts [data-job]').all():
            if 'Reviewed cross-hour' not in check.locator('..').text_content(): check.check()
        p.select_option('#ivAspect','both')
        size=int(os.getenv('INTERVIEW_SIZE','360'))
        p.select_option('#ivSize',str(size))
        p.click('#ivExport')
        p.wait_for_function("document.getElementById('ivStatus').textContent.startsWith('2 / 10') || document.getElementById('ivClose').textContent==='Close'",timeout=120000)
        shot()
        assert '2 / 10' in p.inner_text('#ivStatus')
        p.click('#ivClose')
        ready()
        shot()
        saved=p.evaluate("""async()=>{
          const d=await navigator.storage.getDirectory(),result={}
          for await(const [n,h] of d.entries())if(n.endsWith('.srt')){
            const f=await (await d.getFileHandle(n.slice(0,-4)+'.mp4')).getFile()
            result[f.name]=f.lastModified
          }
          return result
        }""")
        assert saved
        p.click('#ivExport')
        p.wait_for_selector('#ivFile:enabled',state='attached',timeout=300000)
        shot()
        assert '10 outputs ready' in p.inner_text('#ivStatus')
        manifest=p.evaluate("""async()=>{
          const d=await navigator.storage.getDirectory()
          for await(const [n,h] of d.entries())if(n.startsWith('take-one-')&&n.endsWith('.json'))
            return JSON.parse(await (await h.getFile()).text())
        }""")
        assert len(manifest)==len(set(r['file'] for r in manifest))==10
        offsets=[]
        def sound(file,start,seconds):
            raw=subprocess.check_output(['ffmpeg','-loglevel','error','-ss',str(start),'-i',str(file),
                '-vn','-t',str(seconds),'-ac','1','-ar','48000','-f','f32le','-'])
            return np.frombuffer(raw,np.float32)
        for row in manifest:
            name=row['file']
            assert row['audio']=='AAC-LC' and row['frames']==6
            data=p.evaluate("""async name=>{
              const d=await navigator.storage.getDirectory()
              const f=await (await d.getFileHandle(name)).getFile()
              const uri=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(f)})
              return {time:f.lastModified,bytes:uri.split(',')[1]}
            }""",name)
            if name in saved: assert data['time']==saved[name]
            path=Path(tmp)/name
            path.write_bytes(base64.b64decode(data['bytes']))
            subprocess.run(['ffmpeg','-loglevel','error','-xerror','-i',str(path),'-f','null','-'],check=True)
            info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)]))
            stream=next(s for s in info['streams'] if s['codec_type']=='video')
            dims=[size*16//9,size]
            assert [stream['width'],stream['height']]==(dims[::-1] if row['view']=='tall' else dims)
            assert int(stream['nb_frames'])==6
            audio=next(s for s in info['streams'] if s['codec_type']=='audio')
            assert abs(float(audio['duration'])-.2)<.001
            start=row['ranges'][0][0]/30
            reference=sound(video,start-.06,.32)
            rendered=sound(path,0,.2)
            if np.max(np.abs(reference))>.01:
                match=np.correlate(reference,rendered,'valid')
                offset=(int(np.argmax(match))-2880)/48
                offsets.append(offset)
                assert abs(offset)<33,offset
        print('Audio displacement in ms',offsets,flush=True)
        assert offsets, 'Provide a fixture with audible speech at 60:01.5.'
        assert not errors,errors
        print('PASS',size,'10 independently decoded outputs,',len(saved),'resumed without rewriting',flush=True)
    except Exception:
        shot()
        raise
    finally:b.close()
