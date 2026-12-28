"""Real Studio mixer, live Web Audio and FFmpeg verification of Blood MP4.
Run from the repo root with CHROMIUM=/path/to/chromium python3 web/tests/mixer.py.
"""
import math
import os
import struct
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread

import numpy as np
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), Local) as server, sync_playwright() as pw, TemporaryDirectory() as tmp:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/docs/studio/'
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(90000)
    page.add_init_script("""window.showSaveFilePicker=undefined
      window.gains=[]
      const set=AudioParam.prototype.setTargetAtTime
      AudioParam.prototype.setTargetAtTime=function(level,...args){
        this.target=level
        return set.call(this,level,...args)
      }
      const make=AudioContext.prototype.createGain
      AudioContext.prototype.createGain=function(){
        const gain=make.call(this)
        gains.push(gain)
        return gain
      }""")
    # Right-only source catches channel-zero waveforms. The first second
    # has a distinct value and is trimmed out using an absolute offset.
    files = []
    for name, sample in [('right', (0, 8192)), ('left', (4096, 0))]:
        src = Path(tmp) / (name + '.wav')
        with wave.open(str(src), 'wb') as wav:
            wav.setparams((2, 2, 48000, 0, 'NONE', 'uncompressed'))
            wav.writeframes(struct.pack('<hh', -512, -512)*48000 + struct.pack('<hh', *sample)*48000*4)
        files.append(src)
    page.goto(url+'workbench.css')
    page.evaluate("document.body.innerHTML='<input type=file multiple>'")
    page.set_input_files('input', files)
    page.evaluate("""async()=>{
      const {ingest,save}=await import('./media.js')
      const {project,make,split}=await import('./edit.js')
      const p=project(false)
      p.tracks[1].solo=true // An empty lane should never silence other tracks.
      for(const [i,file] of [...document.querySelector('input').files].entries()){
        const a=await ingest(file)
        p.tracks[i+3].clips=[make('audio',a.name,0,120,{src:a.id,off:30,max:a.len})]
      }
      split(p,p.tracks[3].clips[0].id,60)
      p.tracks[3].clips[1].volume=.5
      await save(p)
    }""")

    def open_audio():
        page.wait_for_selector('body[data-ready=true]')
        page.click('#pages [data-page=audio]')
        page.wait_for_selector('#trackMixer')
        assert page.locator('.mixerStrip').count() == 2

    def waves():
        return page.locator('.clipWave').evaluate_all("""els=>els.map(el=>{
          const a=el.getContext('2d').getImageData(1,0,1,el.height).data
          return a.filter((v,i)=>i%4===3&&v>0).length
        })""")

    def set_gain(db):
        fader.evaluate("""(el,db)=>{
          for(const v of [-3,db]){
            el.value=v
            el.dispatchEvent(new Event('input',{bubbles:true}))
          }
          el.dispatchEvent(new Event('change',{bubbles:true}))
        }""", db)

    page.goto(url)
    open_audio()
    print('PASS opened mixer from saved project', flush=True)
    fader = page.get_by_role('slider', name='Voice gain in dB')
    solo = page.get_by_role('button', name='Solo Voice', exact=True)
    mute = page.get_by_role('button', name='Mute Voice', exact=True)
    original = waves()
    assert original[0] > original[1] > 5, original
    set_gain(-6)
    assert waves()[0] < original[0]
    page.click('#undo')
    assert fader.input_value() == '0'
    page.click('#redo')
    assert fader.input_value() == '-6'
    page.get_by_role('button', name='Reset Voice gain').click()
    assert waves() == original
    # Inspect the live context's scheduled gains in the same task. Slow
    # headless hosts can otherwise run out the whole four-second program
    # between separate Playwright inputs.
    edits = page.evaluate("""()=>{
      const play=document.querySelector('#play')
      const strip=document.querySelector('.mixerStrip')
      const slider=strip.querySelector('input'),[mute,solo]=strip.querySelectorAll('button')
      const levels=()=>gains.map(g=>g.gain.target)
      play.click()
      slider.value=-6
      slider.dispatchEvent(new Event('input',{bubbles:true}))
      slider.dispatchEvent(new Event('change',{bubbles:true}))
      const gain=levels()
      solo.click()
      const alone=levels()
      mute.click()
      const muted=levels()
      solo.click()
      const again=levels()
      if(!play.title.includes('Pause'))throw Error('Mixer interrupted playback')
      play.click()
      return [gain,alone,muted,again]
    }""")
    level = math.pow(10, -6/20)
    assert np.allclose(edits, [[level, level/2, 1], [level, level/2, 0],
                               [0, 0, 1], [level, level/2, 0]]), edits
    assert mute.get_attribute('aria-pressed') == 'false'
    assert waves()[2] <= 2
    page.wait_for_selector('#saveStatus:text("Saved locally")')
    print('PASS active playback and undo', flush=True)
    page.reload()
    open_audio()
    assert fader.input_value() == '-6'
    assert solo.get_attribute('aria-pressed') == 'true'
    assert waves()[2] <= 2
    page.click('#export')
    page.select_option('#size', '360')
    page.select_option('#encoder', 'balanced')
    page.click('#run')
    page.wait_for_selector('#download', timeout=120000)
    with page.expect_download() as download:
        page.click('#download')
    out = Path(tmp) / 'mix.mp4'
    download.value.save_as(out)
    raw = check_output(['ffmpeg', '-loglevel', 'error', '-i', str(out), '-vn', '-f', 's16le',
                        '-ac', '2', '-ar', '48000', '-'])
    pcm = np.frombuffer(raw, dtype='<i2').reshape(-1, 2)
    value = 8192*level
    assert pcm.shape == (4*48000, 2)
    assert np.all(pcm[:, 0] == 0)
    assert np.allclose(pcm[:96000, 1], value, atol=1)
    assert np.allclose(pcm[96000:, 1], value/2, atol=1)
    assert not errors, errors
    print('PASS live gain, mute and solo, stereo waveforms, undo/redo, reload, frame-exact Blood MP4 after split')
    browser.close()
    server.shutdown()
