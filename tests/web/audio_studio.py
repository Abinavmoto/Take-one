"""Exercise the actual studio in Chromium including recording, auto edit and local restore.

CHROMIUM=/path/to/chromium FSDD_DIR=/path/to/recordings python tests/web/audio_studio.py
"""
import functools
import io
import math
import os
import pathlib
import struct
import threading
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

DOCS = pathlib.Path(__file__).resolve().parents[2] / 'docs'
ARTIFACTS = os.getenv('ARTIFACT_DIR')


def fixture():
    data = bytearray(12 * 8000 * 2)
    for index, start in enumerate([1, 4, 7, 10]):
        if os.getenv('FSDD_DIR'):
            path = pathlib.Path(os.environ['FSDD_DIR']) / f'{index}_theo_3.wav'
            with wave.open(str(path)) as source:
                assert source.getframerate() == 8000 and source.getnchannels() == 1 and source.getsampwidth() == 2
                island = source.readframes(source.getnframes())
        else:
            # Procedural acoustic fixture for local runs without the dataset.
            island = bytearray()
            for j in range(8000):
                t = 1 + j / 8000
                phase = 2 * math.pi * (120 + 6*t) * t
                sample = sum(math.sin(phase*k) / (1+abs(k-6)) for k in range(1, 19))
                island.extend(struct.pack('<h', round(512 * sample)))
        offset = 16000 * start
        data[offset:offset+len(island)] = island
    wav = io.BytesIO()
    with wave.open(wav, 'wb') as audio:
        audio.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        audio.writeframes(data)
    return {'name':'Narration.wav', 'mimeType':'audio/wav', 'buffer':wav.getvalue()}


def snap(page, filename):
    if ARTIFACTS:
        out = pathlib.Path(ARTIFACTS)
        out.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=out / filename)


handler = functools.partial(SimpleHTTPRequestHandler, directory=DOCS)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), timeout=120000,
        args=['--use-fake-device-for-media-stream=fps=10','--use-fake-ui-for-media-stream',
              '--autoplay-policy=no-user-gesture-required','--disable-gpu','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':1440, 'height':900})
    page.set_default_timeout(80000)
    page.set_default_navigation_timeout(120000)
    errors = []
    page.on('pageerror', lambda error: errors.append(error))
    page.on('console', lambda msg: print(msg.text) if msg.type in ('error','warning') else None)
    page.goto(f'http://127.0.0.1:{server.server_port}/studio/')
    page.wait_for_selector('body[data-ready="true"]')
    assert page.inner_text('#total') == '00:00:12:00'
    page.set_input_files('#files', fixture())
    page.wait_for_selector('.clip.audio')
    page.click('#assist')
    assert 'Narration.wav' in page.inner_text('#sourceClip')
    page.click('#analyse')
    page.wait_for_selector('#apply')
    count = page.locator('#pauses input').count()
    print('Suggestions',count,page.inner_text('#summary'))
    assert count == 5
    snap(page,'pause-review.png')
    page.click('#apply')
    after = page.inner_text('#total')
    assert after < '00:00:08:00'
    assert page.locator('.clip.audio').count()==4
    assert page.locator('.clip.model').count()==4
    print('Ripple trim to', after)
    page.click('#undo')
    assert page.inner_text('#total')=='00:00:12:00'
    page.click('#redo')
    assert page.inner_text('#total')==after
    page.click('#file')
    page.click('#blank')
    page.click('#replace')
    assert page.locator('.clip').count()==0
    page.click('#record')
    page.check('#recScreen')
    page.check('#recCamera')
    page.check('#recMic')
    low_load = os.getenv('LOW_LOAD') == '1'
    if low_load:
        page.check('#recLowLoad')
    page.evaluate("""() => {
        const status=document.querySelector('#alert')
        new MutationObserver(()=>console.warn('Studio',status.textContent))
          .observe(status,{childList:true})
    }""")
    page.click('#beginTake')
    page.wait_for_selector('#finishTake')
    page.wait_for_function("""() => {
      const previews=document.querySelectorAll('#preview video')
      return !document.querySelector('#finishTake') ||
        previews.length===2 && Array.from(previews).every(v=>v.videoWidth && v.currentTime>0)
    }""")
    print('Live preview', page.locator('#preview video').evaluate_all('vs=>vs.map(v=>[v.videoWidth,v.videoHeight])'))
    if low_load:
        assert page.locator('#preview video').first.evaluate('v=>v.videoWidth<=1280 && v.videoHeight<=720')
    page.wait_for_timeout(5000)
    interrupted = False
    if page.is_visible('#captureGap'):
        interrupted = page.get_attribute('#captureGap', 'data-confirmed') == 'true'
        assert 'Audio timing issue on Voice' in page.inner_text('#captureGap')
        print('Live warning', page.inner_text('#captureGap'))
    snap(page,'live-preview.png')
    if page.locator('#finishTake').count():
        page.click('#finishTake')
    page.wait_for_selector('#modal', state='hidden')
    print('Recorded assets', page.locator('.asset').all_inner_texts(), page.inner_text('#alert'))
    assert page.locator('.clip.video').count()==2
    assert page.locator('.clip.audio').count()==1
    assert page.locator('.asset').count()==3
    lanes = page.locator('.trackName span').all_text_contents()
    assert lanes.index('Camera') < lanes.index('Screen')
    page.wait_for_function("() => document.querySelector('#saveStatus').textContent==='Saved locally'")
    warning = page.is_visible('#audioWarning')
    if interrupted:
        assert warning, 'A confirmed live dropout should be reviewable after Stop'
    before_reload = page.inner_text('#total')
    snap(page,'take.png')
    page.reload()
    page.wait_for_selector('body[data-ready="true"]')
    assert page.inner_text('#total')==before_reload
    assert page.locator('.clip.video').count()==2
    assert page.locator('.clip.audio').count()==1
    assert page.locator('.asset').count()==3
    assert not errors, errors
    assert page.is_visible('#audioWarning') == warning
    if warning:
        page.click('#audioWarning')
        assert 'Missing sound' in page.inner_text('#properties')
        assert page.is_visible('#replaceVoice')
    print('Local restore OK', before_reload, 'low load', low_load, 'audio warning', warning)
    browser.close()
    server.shutdown()
