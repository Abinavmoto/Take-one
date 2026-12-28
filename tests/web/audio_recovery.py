"""Exercise capture and the full-take WAV replacement in the live Studio.
Run CHROMIUM=/path/to/chromium python3 tests/web/audio_recovery.py.
Requires Playwright, FFmpeg with VP8 and a Chromium browser. No devices used.
"""
from array import array
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import run, check_output
from tempfile import TemporaryDirectory
from threading import Thread
import os
import wave
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


root = Path(__file__).resolve().parents[2] / 'docs'
with ThreadingHTTPServer(('127.0.0.1', 0), partial(Local, directory=root)) as server, TemporaryDirectory() as tmp, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/studio/'
    movie = Path(tmp) / 'screen.webm'
    run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=64x64:r=10:d=1',
         '-c:v', 'libvpx', '-threads', '1', movie], check=True)
    for filename, channels, n in [('short', 1, 47999), ('stereo', 2, 48000), ('clean', 1, 48000)]:
        with wave.open(str(Path(tmp) / (filename + '.wav')), 'wb') as out:
            out.setparams((channels, 2, 48000, 0, 'NONE', 'uncompressed'))
            markers = array('h', [4096]*12000 + [8192]*12000 + [-4096]*24000)
            out.writeframes((markers[:n]*channels).tobytes())
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--disable-gpu', '--disable-dev-shm-usage', '--no-sandbox'])
    page = browser.new_page(viewport={'width': 1360, 'height': 860})
    page.set_default_timeout(90000)
    page.add_init_script('window.showSaveFilePicker=undefined')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url + 'workbench.css')
    page.evaluate("document.body.innerHTML='<input type=file>'")
    page.set_input_files('input', movie)
    page.evaluate("""async()=>{
      const {prepareCapture,CaptureClock}=await import('./sync.js')
      const {ingest,save}=await import('./media.js')
      const {project,make,split}=await import('./edit.js')
      await prepareCapture()
      const c=new CaptureClock(0)
      for(const [timestamp,n,value] of [[0,9600,.25],[500000,24000,.5]]){
        const packet=new AudioData({timestamp,numberOfFrames:n,numberOfChannels:1,
          sampleRate:48000,format:'f32-planar',data:new Float32Array(n).fill(value)})
        c.add(packet,1000)
        packet.close()
      }
      const {blob,sync}=c.finish(1000)
      if(sync.missing!==.3)throw Error('Expected a 300 ms clock gap')
      const voice=await ingest(blob,'Voice',1,undefined,'audio')
      const picture=await ingest(document.querySelector('input').files[0],'Screen',1,undefined,'video')
      const p=project(false)
      p.tracks[2].clips=[make('video','Screen',0,30,{src:picture.id,max:30})]
      const first=make('audio','Voice',0,30,{src:voice.id,max:30,volume:.5,sync})
      p.tracks[3].clips=[first]
      split(p,first.id,15)
      p.tracks[3].clips[1].volume=.75
      first.start=first.off=3;first.len=12
      await save(p)
    }""")

    def saved():
        page.wait_for_selector('#saveStatus:text("Saved locally")')
        return page.evaluate("""async()=>{
          const {readProject}=await import('./projects.js')
          const {p}=await readProject()
          return {video:p.tracks[2].clips,audio:p.tracks[3].clips}
        }""")

    page.goto(url)
    page.wait_for_selector('body[data-ready=true]')
    before = saved()
    print("Opened local recording",flush=True)
    page.locator('.clip.audio').first.click()
    page.wait_for_selector('#replaceVoice')
    assert '300 ms' in page.inner_text('#properties')
    for path, issue in [(movie, 'valid 16'), (Path(tmp)/'short.wav', 'too short'),
                        (Path(tmp)/'stereo.wav', 'channel count')]:
        page.set_input_files('#voiceFile', path)
        page.wait_for_function('msg=>document.querySelector("#alert").textContent.includes(msg)', arg=issue)
        assert before == saved()
        print("Expected WAV rejection",issue,flush=True)
    with page.expect_file_chooser() as chooser:
        page.click('#replaceVoice')
    chooser.value.set_files(Path(tmp)/'clean.wav')
    page.wait_for_selector('#properties p:text("clean.wav")')
    after = saved()
    assert after['video'] == before['video']
    assert len({c['src'] for c in after['audio']}) == 1
    assert after['audio'][0]['src'] != before['audio'][0]['src']
    for old, new in zip(before['audio'], after['audio']):
        assert new['voiceReplacement'] and 'sync' not in new
        for key in ['id', 'start', 'len', 'off', 'max', 'volume', 'name']:
            assert new[key] == old[key], (key, old, new)
    page.click('#undo')
    assert saved() == before
    page.click('#redo')
    assert saved() == after
    page.reload()
    page.wait_for_selector('body[data-ready=true]')
    assert saved() == after
    print('PASS 300 ms dropout, WAV validation, split replacement, video unchanged, undo, redo, reload', flush=True)
    page.click('#export')
    page.select_option('#size', '360')
    page.select_option('#encoder', 'balanced')
    page.click('#run')
    page.wait_for_selector('#download')
    with page.expect_download() as download:
        page.click('#download')
    out = Path(tmp) / 'result.mp4'
    download.value.save_as(out)
    raw = check_output(['ffmpeg', '-loglevel', 'error', '-i', out, '-vn', '-ar', '48000', '-ac', '2', '-f', 's16le', '-'])
    samples = array('h', raw)
    expected = array('h', [0]*4800 + [2048]*7200 + [4096]*12000 + [-3072]*24000)
    assert samples[::2] == expected and samples[1::2] == expected
    print('PASS 48,000 replacement samples per channel decoded from Blood MP4 at exact marker positions', flush=True)
    page.route('**/blood-capture.wasm', lambda r: r.abort())
    page.reload()
    page.wait_for_selector('body[data-ready=true]')
    assert saved() == after
    result = page.evaluate("""async()=>{
      const {startCapture}=await import('./capture.js')
      navigator.mediaDevices.getUserMedia=()=>{throw Error('Requested device before checking the module')}
      try{await startCapture({mic:true})}catch(e){return e.message}
    }""")
    assert 'Blood capture unavailable' in result, result
    assert not errors, errors
    print('PASS missing capture module leaves editor usable and requests no mic permission')
    browser.close()
    server.shutdown()
