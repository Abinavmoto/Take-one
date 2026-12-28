"""Offline UI check. Run from the repository root with CHROMIUM=/path/to/chromium
python web/tests/director_media.py [output-parent]. FFmpeg only generates synthetic
test input and independently checks the audio. The studio renders both MP4s.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import mkdtemp
from threading import Thread
from playwright.sync_api import sync_playwright
import io, json, os, struct, subprocess, sys, wave

out = Path(mkdtemp(prefix='take-one-media-',dir=sys.argv[1] if len(sys.argv)>1 else None))
# Use a real seekable, three-second VP8 source, and a separate mono WAV with
# sample markers at 0.50, 1.50 and 2.50 s to catch shifted sound on export.
video = out/'bench.webm'
subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i',
    'testsrc2=size=320x180:rate=30:duration=3','-an','-c:v','libvpx',
    '-deadline','realtime','-threads','1','-g','10',str(video)],check=True)
samples = bytearray(3*48000*2)
for i in (24000,72000,120000):
    samples[2*i:2*i+2]=bytes([0,64])
wav = io.BytesIO()
with wave.open(wav,'wb') as w:
    w.setnchannels(1)
    w.setframerate(48000)
    w.setsampwidth(2)
    w.writeframes(samples)

class Local(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

server=ThreadingHTTPServer(('127.0.0.1',0),Local)
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/docs/studio/?create=1'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':960})
    page.set_default_timeout(130000)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.on('console',lambda m:print(m.type,m.text[:140],flush=True) if m.type=='error' else None)
    page.goto(url)
    page.wait_for_selector('#brief')
    print('Brief ready',flush=True)
    page.fill('#brief','Cut my footage into a 3-second highlights reel. Use my audio and zoom in. Make YouTube and X versions.')
    assert page.input_value('#seconds')=='3' and page.input_value('#format')=='both'
    page.set_input_files('#dFiles',[
        {'name':video.name,'mimeType':'video/webm','buffer':video.read_bytes()},
        {'name':'reference.wav','mimeType':'audio/wav','buffer':wav.getvalue()}])
    page.wait_for_selector('#buildScenes:enabled')
    assert page.locator('#dAssets input:checked').count()==2,page.inner_text('#dError')
    assert page.inner_text('#dAudio option:checked')=='reference.wav'
    page.click('#dScriptBox summary')
    page.fill('#dScript','Find the motion.\nWatch the detail.')
    page.click('#buildScenes')
    page.wait_for_selector('#applyPlan, #dError')
    assert page.locator('#applyPlan').count(),page.inner_text('dialog')
    assert page.locator('.dScene').count()==2
    assert 'Blood shot ranking' in page.inner_text('dialog')
    page.locator('.dLineText').first.fill('Watch the motion.')
    page.fill('#movieName','Test bench')
    page.click('#showTall')
    page.wait_for_function('document.querySelector("#dShot").height>document.querySelector("#dShot").width')
    page.click('#showWide')
    page.wait_for_function('document.querySelector("#dShot").width>document.querySelector("#dShot").height')
    print('Blood ranking, two storyboard scenes, both previews',flush=True)
    page.click('#applyPlan')
    page.wait_for_selector('dialog',state='hidden')
    assert page.inner_text('#total')=='00:00:03:00'
    assert page.locator('.clip.video').count()>=2
    assert page.locator('.clip.audio').count()==1
    assert page.locator('.clip.text').count()==2
    assert 'Watch the motion.' in page.inner_text('#arrange')
    page.click('#export')
    assert page.input_value('#exportViews')=='both'
    page.select_option('#size','360')
    assert page.input_value('#encoder')=='balanced'
    page.click('#run')
    page.wait_for_selector('#done',timeout=300000)
    assert page.locator('#pairFiles a').count()==2,page.inner_text('dialog')
    print(page.inner_text('#pairFiles'),flush=True)
    for key,dims in [('Wide',(640,360)),('Tall',(360,640))]:
        with page.expect_download() as request:
            page.click('#download'+key)
        path=out/request.value.suggested_filename
        request.value.save_as(path)
        v,a=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames','-show_streams',
              '-of','json',str(path)]))['streams']
        assert (v['width'],v['height'])==dims and int(v['nb_frames'])==int(v['nb_read_frames'])==90
        assert v['codec_name']=='h264' and v['avg_frame_rate']=='30/1'
        assert a['codec_name']=='aac' and a['profile']=='LC' and int(a['sample_rate'])==48000
        assert float(v['duration'])==float(a['duration'])==3
        pcm=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror',
            '-threads','1','-i',str(path),'-map','0:a','-f','s16le','-'])
        assert len(pcm)==3*48000*4
        # WAV decode normalizes the PCM. Allow one sample value unit of
        # rounding on either channel, with no tolerance in marker timing.
        markers=[(i,l,r) for i,(l,r) in enumerate(struct.iter_unpack('<hh',pcm)) if l or r]
        assert [i for i,_,_ in markers]==[24000,72000,120000]
        assert all(max(abs(l-16384),abs(r-16384))<=1 for _,l,r in markers)
        print('PASS',path,dims,'90 frames with exact 48 kHz timing markers',flush=True)
    page.click('#done')
    assert page.input_value('#ratio')=='wide'
    assert not errors,errors
    browser.close()
server.shutdown()
