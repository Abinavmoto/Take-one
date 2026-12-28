"""TXT scripts and SRT files import as caption tracks in the browser studio.

CHROMIUM=/path/to/chrome python3 tests/web/script_import.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).resolve().parent / 'fixtures'
SCRIPT = FIXTURES / 'script.txt'
SRT = FIXTURES / 'captions.srt'


def launch(pw):
    return pw.chromium.launch(
        headless=True,
        executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
        args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])


def new_project(page):
    page.click('#file')
    page.click('#blank')
    page.wait_for_selector('#replace')
    page.wait_for_function("!document.querySelector('#replace').disabled")
    page.click('#replace')
    page.wait_for_function("document.querySelector('#name').value==='Untitled edit'")
    page.wait_for_function("!document.querySelector('#modal').open")


def captions(page):
    return page.evaluate("""() => window.takeone.getProject().then(p =>
      p.tracks.filter(t => t.type==='text').flatMap(t => t.clips.map(c => c.name)))""")


def wait_import(page):
    page.wait_for_function("!document.querySelector('#modal').open")
    page.wait_for_function("window.takeone.getProject().then(p => p.tracks.some(t => t.type==='text' && t.clips.length))")


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    script = SCRIPT.read_text()
    lines = [line.strip() for line in script.splitlines() if line.strip()]
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = launch(pw)
        page = browser.new_page()
        page.set_default_timeout(30000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.wait_for_function('window.takeone && window.takeone.version')

        parsed = page.evaluate("""async (text) => {
          const {parseScript} = await import('/docs/studio/edit.js')
          return parseScript(text).map(c => ({name:c.name, start:c.start, len:c.len}))
        }""", script)
        assert [c['name'] for c in parsed] == lines, parsed
        assert parsed[0]['start'] == 0 and parsed[-1]['start'] + parsed[-1]['len'] > 30, parsed

        new_project(page)
        page.set_input_files('#files', str(SCRIPT))
        wait_import(page)
        assert page.locator('#modal').is_visible() is False
        assert 'Use a browser-readable' not in page.inner_text('body')
        got = captions(page)
        assert got == lines, got

        new_project(page)
        page.evaluate("""async (text) => {
          const file = new File([text], 'script.txt', {type:'text/plain'})
          const dt = new DataTransfer()
          dt.items.add(file)
          document.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:dt}))
        }""", script)
        wait_import(page)
        assert captions(page) == lines, captions(page)

        new_project(page)
        page.set_input_files('#files', str(SRT))
        wait_import(page)
        srt_lines = captions(page)
        assert srt_lines == lines, srt_lines

        browser.close()
        server.shutdown()
    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))
    print('script import', len(lines), 'TXT and SRT cues ok')


if __name__ == '__main__':
    run()
