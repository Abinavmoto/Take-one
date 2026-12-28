"""Save draft then Edit timeline opens the just-saved interview cut.

CHROMIUM=/path/to/chrome python3 tests/web/interview_edit.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import check_call
from tempfile import TemporaryDirectory
from threading import Thread
import os

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SRT = Path(__file__).resolve().parent / 'fixtures' / 'interview.srt'


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        video = Path(tmp) / 'interview.webm'
        # The SRT runs past three minutes, and opening a draft reads the soundtrack.
        check_call(['ffmpeg', '-y', '-f', 'lavfi', '-i', 'color=c=0x1a3040:s=320x180:r=2:d=200',
                    '-f', 'lavfi', '-i', 'sine=f=220:d=200', '-c:v', 'libvpx', '-c:a', 'libopus',
                    '-b:v', '30k', '-shortest', '-deadline', 'realtime', '-cpu-used', '8',
                    str(video)], stdout=open(os.devnull, 'w'), stderr=open(os.devnull, 'w'))
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            headless=True,
            executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])
        page = browser.new_page()
        page.set_default_timeout(60000)
        errors = []
        dialogs = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('dialog', lambda d: (dialogs.append(d.message), d.accept() if 'Replace the current subtitles' in d.message else d.dismiss()))
        page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.click('#interviewsButton')
        page.wait_for_selector('#ivFile')
        page.set_input_files('#ivFile', str(video))
        page.wait_for_function("document.querySelector('#ivStatus')?.textContent.includes('load a timed SRT')")
        page.wait_for_function("!document.querySelector('#ivSrt').disabled")
        page.set_input_files('#ivSrt', str(SRT))
        page.wait_for_function("document.querySelector('#ivStatus')?.textContent.includes('Timed subtitles ready')")
        page.fill('#ivQuery', 'ice shell')
        page.wait_for_selector('#ivResults button[data-range]')
        page.click('#ivResults button[data-range]')
        page.wait_for_selector('#ivIn')
        start = page.input_value('#ivIn')
        stop = page.input_value('#ivOut')
        page.fill('#ivIn', start)
        page.fill('#ivOut', stop)
        page.dispatch_event('#ivOut', 'change')
        if page.locator('#ivReview').is_visible():
            page.check('#ivAck')
        page.wait_for_function("!document.querySelector('#ivSave').disabled")
        page.click('#ivSave')
        page.wait_for_function("document.querySelector('#ivHint')?.textContent.includes('Draft saved') || document.querySelector('#ivCount')?.textContent.includes('1')")
        page.click('#ivEdit')
        try:
            page.wait_for_function("!document.querySelector('#modal').open")
        except Exception:
            raise SystemExit('Edit timeline did not open: ' + page.inner_text('#ivStatus') + ' dialogs=' + repr(dialogs))
        page.wait_for_function("window.takeone.getProject().then(p => !!p.interview)")
        project = page.evaluate('() => window.takeone.getProject()')
        text = ' '.join(c['name'] for t in project['tracks'] for c in t['clips'] if c['kind']=='text')
        assert 'ice shell' in text.lower(), text
        leftover = [m for m in dialogs if 'already saved' in m or 'separate draft' in m]
        assert not leftover, leftover
        browser.close()
        server.shutdown()
    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))
    print('interview edit after save ok')


if __name__ == '__main__':
    run()
