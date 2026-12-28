"""Covryn cut detection and the per-segment tracking report.

CHROMIUM=/path/to/chrome python3 tests/web/tracking_report.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json, os, sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CLIP = Path(os.environ.get('TRACKING_CLIP', Path(__file__).resolve().parent / 'fixtures' / '3d-printing-fims.webm'))
SEED = {'x': 0.50, 'y': 0.46, 'w': 0.20, 'h': 0.24}


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    if not CLIP.is_file():
        raise SystemExit(f'Missing fixture {CLIP}')
    handler = partial(Local, directory=str(ROOT))
    artifacts = Path('/opt/cursor/artifacts')
    artifacts.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM', '/usr/local/bin/google-chrome'),
            args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
                  '--autoplay-policy=no-user-gesture-required'],
            headless=True)
        page = browser.new_page(viewport={'width': 1440, 'height': 900})
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.set_default_timeout(180000)
        origin = f'http://127.0.0.1:{server.server_port}'
        page.goto(origin + '/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.click('#file')
        page.click('#blank')
        page.click('#replace')
        page.set_input_files('#files', str(CLIP))
        print('imported', flush=True)
        page.wait_for_selector('#trackAction', timeout=60000)
        page.locator('.clip').first.click()
        page.click('#trackAction')
        page.wait_for_selector('#modal[open] canvas')
        page.wait_for_selector('[data-start]:enabled')
        canvas = page.locator('#modal canvas')
        box = canvas.bounding_box()
        page.mouse.move(box['x'] + 0.40 * box['width'], box['y'] + 0.34 * box['height'])
        page.mouse.down()
        page.mouse.move(box['x'] + 0.60 * box['width'], box['y'] + 0.58 * box['height'])
        page.mouse.up()
        assert page.locator('[data-target]').inner_text() == 'Manual region'
        started = page.evaluate('performance.now()')
        page.locator('[data-start]').click()
        print('tracking', flush=True)
        page.wait_for_selector('[data-clear]:visible')
        elapsed = page.evaluate('performance.now()') - started
        report = page.locator('[data-report]').inner_text()
        legend = page.locator('[data-segments]').inner_text()
        data = page.evaluate("""() => {
          const cells = [...document.querySelectorAll('[data-strip] i')].map(el => el.className)
          return {cells, stripHidden: document.querySelector('[data-strip]').hidden}
        }""")
        page.locator('#modal').screenshot(path=str(artifacts / 'tracking-scene-cut-report.png'))
        print(json.dumps({'elapsedMs': round(elapsed), 'report': report, 'legend': legend, **data}, indent=2))
        assert 'likely scene change' in report, report
        assert '0 likely scene changes' not in report, report
        assert not data['stripHidden'] and data['cells'], data
        assert 'tracked' in data['cells'] and 'lost' in data['cells'] and 'cut' in data['cells'], data['cells']
        assert 'Tracked' in legend and 'Lost' in legend and 'Cut at' in legend, legend
        assert 'Split the clip and pick the target again' in report, report
        page.locator('[data-cancel]').click()
        page.wait_for_selector('.clip .trackMark.cut')
        marks = page.evaluate("""() => [...document.querySelectorAll('.clip .trackMark')].map(el => el.className)""")
        assert any('tracked' in m for m in marks) and any('lost' in m for m in marks) and any('cut' in m for m in marks), marks
        page.screenshot(path=str(artifacts / 'tracking-timeline-markers.png'))

        measured = page.evaluate("""async (seed) => {
          const {ingest} = await import('/docs/studio/media.js')
          const {trackSource} = await import('/docs/studio/tracking.js')
          const blob = await (await fetch('/tests/web/fixtures/3d-printing-fims.webm')).blob()
          const asset = await ingest(new File([blob], '3d-printing-fims.webm', {type: 'video/webm'}))
          const t0 = performance.now()
          const tracking = await trackSource(asset, {start: 0, len: asset.len, seed})
          const ms = performance.now() - t0
          const firstShot = tracking.path.filter(p => p.at < 315)
          return {
            ms, len: asset.len, cuts: tracking.cuts, segments: tracking.segments,
            samples: tracking.path.length,
            good: tracking.path.filter(p => p.confidence >= .2).length,
            firstShotGood: firstShot.filter(p => p.confidence >= .2).length,
            firstShotSamples: firstShot.length,
            afterCut: tracking.path.filter(p => tracking.cuts.length && p.at > tracking.cuts[0]).map(p => p.confidence)
          }
        }""", SEED)
        print(json.dumps(measured, indent=2))
        cuts = measured['cuts']
        assert cuts, measured
        near = [c for c in cuts if 315 <= c <= 390]
        assert near, f'expected a cut near 12 s, got {cuts}'
        early = [c for c in cuts if c < 315]
        assert not early, f'false cuts in the first shot: {early}'
        settle = [c for c in cuts if 360 <= c < 450]
        assert not settle, f'false cuts while the close-up settles: {settle}'
        assert measured['firstShotGood'] == measured['firstShotSamples'], measured
        assert measured['segments'][0]['status'] == 'tracked', measured['segments']
        assert any(s['status'] == 'cut' and 315 <= s['start'] <= 390 for s in measured['segments']), measured['segments']
        assert any(s['status'] == 'lost' for s in measured['segments']), measured['segments']
        if measured['afterCut']:
            assert max(measured['afterCut']) == 0, measured['afterCut']
        assert not errors, errors
        (artifacts / 'tracking-report.json').write_text(json.dumps({
            'elapsedMs': round(elapsed), 'directMs': round(measured['ms']),
            'cuts': cuts, 'report': report, 'legend': legend, 'measured': measured
        }, indent=2))
        browser.close()
        server.shutdown()
    print('Tracking report passed.')


if __name__ == '__main__':
    sys.exit(main() or 0)
