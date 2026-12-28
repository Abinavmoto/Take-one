"""Pause a live Vosk run, reopen, finish and correct a cue through Studio.
Pass the English directory from web/transcription/README.md. No network required.
CHROMIUM=/path/to/chromium python3 web/tests/index_resume.py /path/to/speech
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}/'
url = origin + 'docs/studio/?interview=1'
pack = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    video = Path(tmp) / 'two-cores.webm'
    run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:r=1:d=128',
         '-i', pack / 'jfk.wav', '-af', 'adelay=1000:all=1,apad=whole_dur=128',
         '-c:v', 'libvpx', '-threads', '1', '-c:a', 'libopus', '-ar', '48000', video], check=True)
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1340, 'height': 880})
    page.set_default_timeout(180000)
    outside, errors = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: outside.append(r.url) if r.url.startswith('http') and not r.url.startswith(origin) else None)
    page.route('https://**/*', lambda r: r.abort())

    def idle():
        page.wait_for_selector('#ivFile:enabled', state='attached')

    def attach():
        page.set_input_files('#ivFile', video)
        idle()
        page.set_input_files('#ivPack', [pack / 'vosk.js', pack / 'model.tar.gz'])

    def reopen():
        page.reload()
        idle()
        if page.input_value('#ivSource') != digest:
            page.select_option('#ivSource', digest)
            idle()
        if not page.is_enabled('#ivEdit'):
            attach()

    try:
        page.goto(url)
        idle()
        attach()
        digest = page.input_value('#ivSource')
        page.click('#ivStart')
        page.wait_for_function("document.querySelector('#ivStatus').textContent.startsWith('1/2')")
        page.click('#ivPause')
        idle()
        assert 'Paused' in page.inner_text('#ivStatus')
        partial = page.inner_text('#ivCoverage')
        assert '00:02:00' in partial
        reopen()
        assert '00:02:00' in page.inner_text('#ivCoverage')
        assert 'Resume' in page.inner_text('#ivStart')
        page.click('#ivStart')
        idle()
        assert 'Indexed' in page.inner_text('#ivStart') and page.is_disabled('#ivStart')
        print('PASS UI pause after first verified core, relink, resume, completion', partial,
              page.inner_text('#ivCoverage'), flush=True)
        page.fill('#ivQuery', 'country')
        page.wait_for_selector('#ivResults [data-range]')
        line = page.locator('.ivLine textarea').first
        line.fill('Corrected local line.')
        line.press('Tab')
        page.wait_for_function("document.querySelector('#ivStatus').textContent.includes('Correction saved')")
        reopen()
        assert page.is_disabled('#ivStart')
        page.fill('#ivQuery', 'Corrected local line')
        page.wait_for_selector('#ivResults [data-range]')
        assert 'Corrected local line' in line.input_value()
        # The restored real speech index shares the same one-use gate as
        # imported captions. Only a synthetic correction enters this preview.
        page.click('#ivOnline')
        page.wait_for_selector('#rvGroups textarea')
        checked = 0
        for row in page.locator('#rvGroups .rvLine').all():
            if row.locator('textarea').input_value() == 'Corrected local line.':
                row.locator('input').check()
                checked += 1
                break
        assert checked == 1
        page.fill('#rvRecipient', 'Preview only')
        page.fill('#rvModel', 'local-fixture')
        page.fill('#rvUrl', origin + 'v1/chat/completions')
        page.click('#rvPreview')
        page.wait_for_selector('#rvInspect')
        assert 'Corrected local line.' in page.inner_text('#rvSummary')
        assert 'country' not in page.locator('#rvBody').text_content()
        assert page.is_disabled('#rvSend') and not page.is_checked('#rvConsent')
        page.click('#rvClose')
        assert 'Corrected local line' in line.input_value()
        assert not errors and not outside, (errors, outside)
        print('PASS corrected line searched and previewed after warm reopen, kept local with no external requests')
    except Exception:
        print(page.locator('#ivStatus,#ivCoverage,#ivErrors').all_text_contents(), errors, outside)
        raise
    finally:
        browser.close()
        server.shutdown()
