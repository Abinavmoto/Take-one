"""Caption-only export from TXT and SRT files.

CHROMIUM=/path/to/chrome python3 web/tests/txt_captions.py
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import os
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class Local(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def export_mp4(page, dest):
    page.click('#export')
    page.wait_for_selector('#run')
    page.select_option('#size', '360')
    page.select_option('#encoder', 'compact')
    page.click('#run')
    page.wait_for_selector('#download')
    with page.expect_download() as download:
        page.click('#download')
    download.value.save_as(str(dest))
    page.click('#done')


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/docs/studio/'

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    tmp = Path(tmp)
    timed = tmp / 'timed.txt'
    plain = tmp / 'plain.txt'
    srt = tmp / 'captions.srt'
    timed.write_text('0 1500 Take One *studio*\n1500 3000 Caption only from TXT\n')
    plain.write_text('First card\nSecond card\n')
    srt.write_text('1\n00:00:00,000 --> 00:00:01,500\nTake One studio\n\n2\n00:00:01,500 --> 00:00:03,000\nCaption only from SRT\n')
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1360, 'height': 860}, accept_downloads=True)
    page.add_init_script('delete window.showSaveFilePicker')
    page.set_default_timeout(60000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function('window.takeone')
    page.evaluate('() => window.takeone.ready')

    def blank():
        page.click('#file')
        page.click('#blank')
        page.click('#replace')
        page.wait_for_function("document.getElementById('name').value==='Untitled edit'")

    def import_caption(path):
        page.click('#import')
        page.set_input_files('#files', str(path))
        page.wait_for_function("document.querySelectorAll('.clip.text').length>0")

    blank()
    assert '.txt' in page.get_attribute('#files', 'accept')
    import_caption(timed)
    project = page.evaluate('() => window.takeone.getProject()')
    cues = [c for t in project['tracks'] for c in t['clips'] if c['kind'] == 'text']
    assert [c['name'] for c in cues] == ['Take One studio', 'Caption only from TXT'], cues
    assert cues[0]['highlight'] == 'studio'
    timed_mp4 = tmp / 'timed.mp4'
    export_mp4(page, timed_mp4)

    blank()
    import_caption(plain)
    project = page.evaluate('() => window.takeone.getProject()')
    cues = [c for t in project['tracks'] for c in t['clips'] if c['kind'] == 'text']
    assert [c['name'] for c in cues] == ['First card', 'Second card'], cues
    plain_mp4 = tmp / 'plain.mp4'
    export_mp4(page, plain_mp4)

    blank()
    import_caption(srt)
    srt_mp4 = tmp / 'srt.mp4'
    export_mp4(page, srt_mp4)
    browser.close()
    assert not errors, errors
    for movie in (timed_mp4, plain_mp4, srt_mp4):
        probe = subprocess.check_output(
            ['ffprobe', '-v', 'error', '-select_streams', 'v:0',
             '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', str(movie)],
            text=True,
        )
        assert probe.startswith('h264,640,360'), probe
print('TXT and SRT caption-only exports passed.')
