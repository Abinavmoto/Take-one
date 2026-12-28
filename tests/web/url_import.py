"""Headless Chrome checks for paste-a-link import.

CHROMIUM=/path/to/chrome python3 tests/web/url_import.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlparse
import json, os, subprocess, tempfile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class CorsFiles(Quiet):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Accept-Ranges', 'bytes')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()


class NoCorsFiles(Quiet):
    pass


def make_clip(path):
    subprocess.check_call([
        'ffmpeg', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
        str(path)
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class MockRelay(Quiet):
    media_url = ''
    captions = '1\n00:00:00,000 --> 00:00:01,000\nHello from captions\n'

    def end_headers(self):
        origin = self.headers.get('Origin', '*')
        self.send_header('Access-Control-Allow-Origin', origin or '*')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET,OPTIONS')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        target = (query.get('url') or [''])[0]
        if parsed.path == '/health':
            return self._json({'ok': True})
        if parsed.path == '/resolve':
            return self._resolve(target)
        if parsed.path == '/media':
            return self._media()
        if parsed.path == '/captions':
            body = self.captions.encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_error(404)

    def _resolve(self, target):
        mapping = {
            'private': ('private', 'This post is private.'),
            'age': ('age_gated', 'This video is age-gated, so it cannot be imported here.'),
            'removed': ('removed', 'This post was removed or is unavailable.'),
            'novideo': ('no_video', 'This post has no video.'),
            'huge': ('too_large', 'This file is too large. Import a file under 512 MiB.'),
        }
        for key, (code, error) in mapping.items():
            if key in target:
                return self._json({'ok': False, 'code': code, 'error': error}, 400)
        captions = []
        if 'youtube.com' in target or 'youtu.be' in target:
            captions = [{'lang': 'en', 'name': 'English', 'url': 'https://www.youtube.com/api/timedtext?v=test'}]
        return self._json({
            'ok': True,
            'kind': 'youtube' if captions else 'x',
            'filename': 'relay-clip.mp4',
            'title': 'Relay clip',
            'media': {'url': self.media_url, 'contentType': 'video/mp4'},
            'captions': captions
        })

    def _media(self):
        data = Path(self.server.clip).read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'video/mp4')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def serve(handler, directory=None):
    if directory:
        handler = partial(handler, directory=str(directory))
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
    Thread(target=server.serve_forever, daemon=True).start()
    return server


def run():
    work = Path(tempfile.mkdtemp(prefix='takeone-url-'))
    clip = work / 'clip.mp4'
    make_clip(clip)
    huge = work / 'huge.mp4'
    huge.write_bytes(b'\x00' * 64)

    studio = serve(Quiet, ROOT)
    cors = serve(CorsFiles, work)
    nocors = serve(NoCorsFiles, work)
    relay = serve(MockRelay)
    relay.clip = clip
    MockRelay.media_url = f'http://127.0.0.1:{nocors.server_port}/clip.mp4'
    # The mock relay serves the clip itself from /media, so the studio never
    # needs CORS on the upstream host.

    chrome = os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome'
    studio_url = f'http://127.0.0.1:{studio.server_port}/docs/studio/'
    cors_url = f'http://127.0.0.1:{cors.server_port}/clip.mp4'
    nocors_url = f'http://127.0.0.1:{nocors.server_port}/clip.mp4'
    relay_url = f'http://127.0.0.1:{relay.server_port}'

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True, executable_path=chrome,
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])
        page = browser.new_page()
        page.set_default_timeout(60000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(studio_url)
        page.wait_for_selector('body[data-ready=true]')
        page.wait_for_function('window.takeone && window.takeone.version')

        # Direct CORS mp4 from another local origin.
        direct = page.evaluate(
            '''async (url) => {
              const api = window.takeone
              await api.ready
              await api.loadProject(await api.blankProject())
              return api.importUrl(url, {captions:false, applyCaptions:false})
            }''', cors_url)
        assert direct['mediaId'] and direct['clipId'], direct
        assert direct['kind'] == 'video', direct
        assets = page.locator('#assets .asset').count()
        assert assets >= 1, 'Imported clip missing from Media'

        # Relay path for a YouTube URL, including caption hand-off.
        page.evaluate('''(relay) => localStorage.setItem('takeone.relayUrl', relay)''', relay_url)
        relayed = page.evaluate(
            '''async ({url, relay}) => {
              const api = window.takeone
              await api.loadProject(await api.blankProject())
              return api.importUrl(url, {relayUrl: relay, applyCaptions: true, captions: true})
            }''', {'url': 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'relay': relay_url})
        assert relayed['via'] == 'relay', relayed
        assert relayed['captions'], relayed
        project = page.evaluate('window.takeone.getProject()')
        texts = [c['name'] for t in project['tracks'] if t['type']=='text' for c in t['clips']]
        assert any('Hello from captions' in name for name in texts), texts

        # Transcription hand-off opens the local Transcribe panel.
        page.evaluate(
            '''async (url) => {
              const api = window.takeone
              await api.loadProject(await api.blankProject())
              await api.importUrl(url, {captions:false, applyCaptions:false, transcribe:true})
            }''', cors_url)
        page.wait_for_selector('#modal[open]')
        heading = page.locator('#modal h2').inner_text()
        assert 'Transcribe' in heading, heading
        page.locator('#cancelTranscribe').click()
        page.wait_for_selector('#modal[open]', state='hidden')

        # UI: Import files → Paste a link, YouTube rights notice, missing relay.
        page.click('#drop')
        page.wait_for_selector('#importUrl')
        page.fill('#importUrl', 'https://youtu.be/dQw4w9WgXcQ')
        page.wait_for_selector('#youtubeRights:not([hidden])')
        rights = page.locator('#youtubeRights').inner_text()
        assert 'own or have rights' in rights, rights
        page.evaluate('localStorage.removeItem("takeone.relayUrl")')
        page.fill('#relayUrl', '')
        page.click('#startUrlImport')
        page.wait_for_selector('#importError')
        message = page.locator('#importError').inner_text()
        assert 'relay' in message.lower(), message
        page.click('#back')

        # Error messages from the mock relay.
        page.evaluate('''(relay) => localStorage.setItem('takeone.relayUrl', relay)''', relay_url)
        for slug, needle in [
            ('https://x.com/a/status/1?private=1', 'private'),
            ('https://www.youtube.com/watch?v=dQw4w9WgXcQ&age=1', 'age-gated'),
            ('https://x.com/a/status/2?removed=1', 'removed'),
            ('https://x.com/a/status/3?novideo=1', 'no video'),
            ('https://www.youtube.com/watch?v=dQw4w9WgXcQ&huge=1', 'too large'),
        ]:
            text = page.evaluate(
                '''async ({url, relay}) => {
                  try { await window.takeone.importUrl(url, {relayUrl: relay, applyCaptions:false}) }
                  catch (e) { return e.message }
                  return 'imported'
                }''', {'url': slug, 'relay': relay_url})
            assert needle in text.lower(), (slug, text)

        unreachable = page.evaluate(
            '''async (url) => {
              try { await window.takeone.importUrl(url, {relayUrl:'http://127.0.0.1:1', applyCaptions:false}) }
              catch (e) { return e.message }
              return 'imported'
            }''', 'https://x.com/a/status/9')
        assert 'relay' in unreachable.lower() and 'reach' in unreachable.lower(), unreachable

        too_large = page.evaluate(
            '''async (url) => {
              try { await window.takeone.importUrl(url, {captions:false, applyCaptions:false}) }
              catch (e) { return e.message }
              return 'imported'
            }''', f'http://127.0.0.1:{cors.server_port}/huge.mp4')
        # The tiny huge.mp4 is under the cap; force the cap with a Content-Length trick below.

        # New storyboard paste-a-link field is present.
        page.goto(studio_url + '?create=1')
        page.wait_for_selector('#dPaste')
        page.click('#dPaste')
        page.wait_for_selector('#dUrl')
        page.fill('#dUrl', cors_url)
        page.click('#dImportUrl')
        page.wait_for_selector('#dAssets input')
        assert page.locator('#dAssets input').count() >= 1

        browser.close()

    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))

    # Size cap: a CORS response that advertises more than 512 MiB.
    class Huge(CorsFiles):
        def do_GET(self):
            self.send_response(200)
            self.send_header('Content-Type', 'video/mp4')
            self.send_header('Content-Length', str(600 * 1024 * 1024))
            self.end_headers()
            self.wfile.write(b'not-a-real-movie')

    huge_server = serve(Huge, work)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True, executable_path=chrome,
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])
        page = browser.new_page()
        page.goto(studio_url)
        page.wait_for_selector('body[data-ready=true]')
        message = page.evaluate(
            '''async (url) => {
              const api = window.takeone
              await api.ready
              try { await api.importUrl(url, {applyCaptions:false}) }
              catch (e) { return e.message }
              return 'imported'
            }''', f'http://127.0.0.1:{huge_server.server_port}/clip.mp4')
        browser.close()
    huge_server.shutdown()
    assert 'too large' in message.lower(), message

    for server in (studio, cors, nocors, relay):
        server.shutdown()
    print('url_import ok', 'direct', direct['kind'], 'relay', relayed['via'])


if __name__ == '__main__':
    run()
