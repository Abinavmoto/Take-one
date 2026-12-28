"""Screen + camera recording places the camera as a Layout inset, then exports.

CHROMIUM=/path/to/chrome python3 web/tests/record_inset.py
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
import subprocess
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class Local(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/docs/studio/'

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv('CHROMIUM'),
        args=[
            '--no-sandbox', '--disable-dev-shm-usage',
            '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
            '--auto-select-desktop-capture-source=Entire screen',
            '--autoplay-policy=no-user-gesture-required',
        ],
    )
    context = browser.new_context(
        viewport={'width': 1360, 'height': 860},
        permissions=['camera', 'microphone'],
        accept_downloads=True,
    )
    page = context.new_page()
    page.add_init_script('delete window.showSaveFilePicker')
    page.set_default_timeout(60000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function('window.takeone')
    page.evaluate('() => window.takeone.ready')
    page.click('#file')
    page.click('#blank')
    page.click('#replace')
    page.wait_for_function("document.getElementById('name').value==='Untitled edit'")
    page.click('#record')
    page.check('#recScreen')
    page.check('#recCamera')
    page.check('#recMic')
    page.click('#beginTake')
    page.wait_for_selector('#finishTake')
    page.wait_for_timeout(1800)
    page.click('#finishTake')
    page.wait_for_function("!document.getElementById('modal').open")
    project = page.evaluate('() => window.takeone.getProject()')
    clips = {c['name']: c for t in project['tracks'] for c in t['clips']}
    assert set(clips) >= {'Screen', 'Camera', 'Voice'}, clips.keys()
    camera = clips['Camera']
    assert camera.get('inset') == 'right', camera
    assert camera.get('scale', 1) == 1, camera
    page.locator('.clip').filter(has_text='Camera').click()
    assert page.input_value('#insetMode') == 'right'
    # Split the screen clip so the take can be edited before export.
    page.locator('.clip').filter(has_text='Screen').click()
    page.keyboard.press('ArrowRight')
    page.keyboard.press('ArrowRight')
    page.click('#split')
    page.click('#export')
    page.wait_for_selector('#run')
    page.select_option('#size', '360')
    page.select_option('#encoder', 'compact')
    page.click('#run')
    page.wait_for_selector('#download')
    with page.expect_download() as download:
        page.click('#download')
    dest = Path('/tmp/takeone-record-inset.mp4')
    download.value.save_as(str(dest))
    browser.close()

assert not errors, errors
probe = subprocess.check_output(
    ['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,profile',
     '-of', 'csv=p=0', str(dest)],
    text=True,
)
assert 'h264' in probe and 'aac' in probe and 'LC' in probe, probe
raw = subprocess.check_output(
    ['ffmpeg', '-v', 'error', '-ss', '0.4', '-i', str(dest), '-vframes', '1',
     '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']
)
frame = np.frombuffer(raw, np.uint8).reshape(360, 640, 3)
# The camera inset draws a light rounded border in the lower right.
border = frame[210:350, 450:630]
assert (border[:, :, 0] > 150).sum() > 20, 'Camera inset border missing from the exported frame'
print('Recorded camera inset, edit and AAC export passed.')
