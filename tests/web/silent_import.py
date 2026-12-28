"""A video with no audio track imports without a blocking Import notes dialog.

CHROMIUM=/path/to/chrome python3 tests/web/silent_import.py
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


def new_project(page):
    page.click('#file')
    page.click('#blank')
    page.wait_for_selector('#replace')
    page.wait_for_function("!document.querySelector('#replace').disabled")
    page.click('#replace')
    page.wait_for_function("document.querySelector('#name').value==='Untitled edit'")
    page.wait_for_function("!document.querySelector('#modal').open")


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        silent = Path(tmp) / 'timelapse.webm'
        voiced = Path(tmp) / 'tone.webm'
        check_call(['ffmpeg', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x240:d=1',
                    '-an', '-c:v', 'libvpx', '-b:v', '200k', str(silent)],
                   stdout=open(os.devnull, 'w'), stderr=open(os.devnull, 'w'))
        check_call(['ffmpeg', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=1',
                    '-f', 'lavfi', '-i', 'sine=f=440:d=1', '-c:v', 'libvpx', '-c:a', 'libopus',
                    '-shortest', str(voiced)],
                   stdout=open(os.devnull, 'w'), stderr=open(os.devnull, 'w'))
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            headless=True,
            executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu',
                  '--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page()
        page.set_default_timeout(30000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.wait_for_function('window.takeone && window.takeone.version')

        new_project(page)
        page.set_input_files('#files', str(silent))
        page.wait_for_function("window.takeone.getProject().then(p => p.tracks.some(t => t.clips.some(c => c.kind==='video')))")
        page.wait_for_function("!document.querySelector('#modal').open")
        heading = page.evaluate("() => document.querySelector('#modal').open ? document.querySelector('#modal h2')?.textContent : ''")
        assert heading != 'Import notes', heading
        body = page.inner_text('body')
        assert 'no decodable audio' not in body
        assert 'Import notes' not in body
        alert = page.locator('#alert')
        if alert.is_visible():
            assert 'no decodable audio' not in alert.inner_text()

        new_project(page)
        page.set_input_files('#files', str(voiced))
        page.wait_for_function("window.takeone.getProject().then(p => p.tracks.some(t => t.clips.some(c => c.kind==='video')))")
        page.wait_for_function("!document.querySelector('#modal').open")
        assert 'no decodable audio' not in page.inner_text('body')

        browser.close()
        server.shutdown()
    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))
    print('silent webm import ok')


if __name__ == '__main__':
    run()
