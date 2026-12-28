"""Export dialog defaults to the X-ready Compact + AAC-LC choice.

CHROMIUM=/path/to/chrome python3 tests/web/export_default.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            headless=True,
            executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])
        page = browser.new_page()
        page.set_default_timeout(30000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.click('#export')
        page.wait_for_selector('#encoder')
        assert page.input_value('#encoder') == 'compact', page.input_value('#encoder')
        assert page.input_value('#audio') == 'aac', page.input_value('#audio')
        options = page.eval_on_selector('#encoder', 'el => [...el.options].map(o => o.value)')
        assert options[0] == 'compact' and 'balanced' in options and 'blood' in options, options
        note = page.inner_text('#note')
        assert 'X' in note and 'AAC-LC' in note, note
        page.select_option('#encoder', 'balanced')
        assert page.input_value('#encoder') == 'balanced'
        page.click('#cancel')
        browser.close()
        server.shutdown()
    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))
    print('export default compact + aac ok')


if __name__ == '__main__':
    run()
