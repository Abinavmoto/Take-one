"""Smoke-test the studio sample-video flows in headless Chrome.

CHROMIUM=/path/to/chrome python3 web/tests/sample_flows.py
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


def ff(*args):
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error', *args])


def probe(path):
    return subprocess.check_output(
        ['ffprobe', '-v', 'error', '-show_entries',
         'stream=codec_type,codec_name,profile,width,height,sample_rate,channels',
         '-of', 'json', str(path)],
        text=True,
    )


def export_mp4(page, dest, size='360'):
    page.click('#export')
    page.wait_for_selector('#run')
    page.select_option('#size', size)
    page.select_option('#encoder', 'compact')
    page.select_option('#audio', 'aac')
    page.click('#run')
    page.wait_for_selector('#download', timeout=180000)
    with page.expect_download() as download:
        page.click('#download')
    download.value.save_as(str(dest))
    page.click('#done')


def close_modal(page):
    if not page.locator('#modal').evaluate('e => e.open'):
        return
    page.wait_for_function("""() => {
      const modal = document.getElementById('modal')
      return !modal.open || !!document.getElementById('back') || !!document.getElementById('ivClose') || !!document.getElementById('skipTranscribe') || !!document.getElementById('skipCaptions')
    }""")
    if page.locator('#modal').evaluate('e => e.open'):
        if page.locator('#back').count():
            page.click('#back')
        elif page.locator('#skipTranscribe').count():
            page.click('#skipTranscribe')
        elif page.locator('#skipCaptions').count():
            page.click('#skipCaptions')
        else:
            page.click('#ivClose')
        page.wait_for_function("!document.getElementById('modal').open")


def blank(page):
    close_modal(page)
    page.click('#file')
    page.click('#blank')
    page.click('#replace')
    page.wait_for_function("document.getElementById('name').value==='Untitled edit'")


def import_files(page, *paths):
    close_modal(page)
    page.set_input_files('#files', [str(p) for p in paths])
    page.wait_for_function("""() => {
      const modal = document.getElementById('modal')
      const reading = modal.open && modal.textContent.includes('Reading local files')
      return !reading && (document.querySelectorAll('.clip').length>0 || modal.open)
    }""")
    close_modal(page)
    page.wait_for_function("document.querySelectorAll('.clip').length>0")


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/docs/studio/'

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    tmp = Path(tmp)
    talk = tmp / 'talk.mp4'
    interview = tmp / 'interview.mp4'
    track = tmp / 'part.webm'
    srt = tmp / 'talk.srt'
    interview_srt = tmp / 'interview.srt'
    script = tmp / 'script.txt'
    obj = tmp / 'part.obj'
    ff('-f', 'lavfi', '-i', 'color=c=0x1b2838:s=640x360:r=30:d=16',
       '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=16',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(talk))
    ff('-f', 'lavfi', '-i', 'color=c=0x243044:s=640x360:r=30:d=8',
       '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=8',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(interview))
    ff('-f', 'lavfi', '-i', 'color=c=0x224466:s=640x360:r=30:d=3',
       '-vf', "geq=r='if(between(X,80+20*T,170+20*T)*between(Y,140,200),220,34)':g='if(between(X,80+20*T,170+20*T)*between(Y,140,200),40,68)':b='if(between(X,80+20*T,170+20*T)*between(Y,140,200),40,102)'",
       '-c:v', 'libvpx', '-b:v', '1M', str(track))
    srt.write_text(
        '1\n00:00:00,000 --> 00:00:04,000\nAnd so my fellow Americans\n\n'
        '2\n00:00:04,000 --> 00:00:08,000\nAsk what you can do\n\n'
        '3\n00:00:08,000 --> 00:00:12,000\nKeep the country moving\n\n'
        '4\n00:00:12,000 --> 00:00:16,000\nAsk what you can do for your country\n'
    )
    interview_srt.write_text(
        '1\n00:00:00,000 --> 00:00:02,000\nAnd so my fellow Americans\n\n'
        '2\n00:00:02,000 --> 00:00:04,000\nAsk what you can do\n\n'
        '3\n00:00:04,000 --> 00:00:06,000\nKeep the country moving\n'
    )
    script.write_text('Take One studio\nCaption only from a TXT script\nExport this as a movie\n')
    obj.write_text(
        'o Body\nv -1 -1 1\nv 1 -1 1\nv 1 1 1\nv -1 1 1\n'
        'v -1 -1 -1\nv 1 -1 -1\nv 1 1 -1\nv -1 1 -1\n'
        'f 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 4 3 7 8\nf 1 4 8 5\nf 2 6 7 3\n'
        'o Jaw\nv 1.4 -0.3 0.3\nv 2.0 -0.3 0.3\nv 2.0 0.3 0.3\nv 1.4 0.3 0.3\n'
        'v 1.4 -0.3 -0.3\nv 2.0 -0.3 -0.3\nv 2.0 0.3 -0.3\nv 1.4 0.3 -0.3\n'
        'f 9 10 11 12\nf 13 16 15 14\nf 9 13 14 10\nf 12 11 15 16\nf 9 12 16 13\nf 10 14 15 11\n'
    )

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
    page.set_default_timeout(90000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function('window.takeone')
    page.evaluate('() => window.takeone.ready')

    # 1. Screen + camera + voice, then a split and export
    blank(page)
    page.click('#record')
    page.check('#recScreen')
    page.check('#recCamera')
    page.check('#recMic')
    page.click('#beginTake')
    page.wait_for_selector('#finishTake')
    page.wait_for_timeout(1600)
    page.click('#finishTake')
    page.wait_for_function("!document.getElementById('modal').open")
    names = page.evaluate("() => [...document.querySelectorAll('.clip')].map(c => c.textContent.trim())")
    assert any('Screen' in n for n in names) and any('Camera' in n for n in names) and any('Voice' in n for n in names), names
    page.locator('.clip').filter(has_text='Screen').click()
    page.keyboard.press('ArrowRight')
    page.keyboard.press('ArrowRight')
    page.click('#split')
    export_mp4(page, tmp / 'flow1.mp4')

    # 2. Long talk to shorts from SRT
    blank(page)
    page.click('#shorts')
    page.wait_for_selector('#shortForm')
    page.set_input_files('#primaryAssetFile', str(talk))
    page.wait_for_function("!document.getElementById('shortForm').disabled")
    page.set_input_files('#cutSrt', str(srt))
    page.wait_for_selector('.picks button')
    page.locator('.picks button').first.click()
    page.select_option('#shortFormat', 'tall')
    page.click('#shortBuild')
    page.wait_for_function("!document.getElementById('modal').open")
    assert page.locator('.clip.text').count() >= 1
    export_mp4(page, tmp / 'flow2.mp4')

    # 3. Interview index from SRT, search, edit
    blank(page)
    page.click('#interviewsButton')
    page.wait_for_selector('#ivFile')
    page.set_input_files('#ivFile', str(interview))
    page.wait_for_function("document.getElementById('ivStatus').textContent.includes('timed SRT')")
    page.set_input_files('#ivSrt', str(interview_srt))
    page.wait_for_function("document.getElementById('ivStatus').textContent.includes('Timed subtitles ready')")
    page.fill('#ivQuery', 'country')
    page.wait_for_selector('[data-range]')
    page.locator('[data-range]').first.click()
    page.click('#ivListen')
    if page.locator('#ivAck').is_visible():
        page.check('#ivAck')
    page.click('#ivEdit')
    page.wait_for_function("!document.getElementById('modal').open")
    export_mp4(page, tmp / 'flow3.mp4')

    # 4. OBJ part callout
    blank(page)
    import_files(page, obj)
    page.wait_for_selector('.clip.model')
    page.evaluate("""async () => {
      const p = await window.takeone.getProject()
      const model = p.tracks.flatMap(t => t.clips).find(c => c.kind === 'model')
      const parts = await window.takeone.parts(model.id)
      if (!parts.includes('Jaw')) throw Error('Missing Jaw part: ' + parts)
      await window.takeone.addCallout(model.id, {part: 'Jaw', text: 'Gripper', time: 0, duration: 3})
    }""")
    export_mp4(page, tmp / 'flow4.mp4')

    # 5. Covryn tracking + callout
    blank(page)
    import_files(page, track)
    page.wait_for_selector('.clip.video')
    page.locator('.clip.video').first.click()
    page.click('#trackAction')
    page.wait_for_selector('#modal canvas')
    page.wait_for_timeout(300)
    box = page.locator('#modal canvas').bounding_box()
    page.mouse.click(box['x'] + box['width'] * 0.22, box['y'] + box['height'] * 0.47)
    page.click('[data-start]')
    page.wait_for_selector('[data-clear]')
    page.click('[data-cancel]')
    page.wait_for_function("!document.getElementById('modal').open")
    page.keyboard.press('Home')
    page.click('#graphics')
    page.wait_for_selector('select[name="kind"]')
    page.select_option('select[name="kind"]', 'arrow')
    page.fill('input[name="headline"]', 'Moving part')
    page.check('input[name="track"]')
    page.click('#motionSave')
    page.wait_for_function("!document.getElementById('modal').open")
    export_mp4(page, tmp / 'flow5.mp4')

    # 6. Caption-only SRT, and TXT when the importer accepts it
    blank(page)
    import_files(page, srt)
    page.wait_for_selector('.clip.text')
    export_mp4(page, tmp / 'flow6-srt.mp4')
    accept = page.get_attribute('#files', 'accept') or ''
    txt_imported = '.txt' in accept
    if txt_imported:
        blank(page)
        import_files(page, script)
        page.wait_for_selector('.clip.text')
        export_mp4(page, tmp / 'flow6-txt.mp4')
    else:
        print('TXT caption import is not on this build; SRT caption-only still ran.')

    # 7. X-ready 16:9 and 9:16
    blank(page)
    import_files(page, talk, srt)
    page.wait_for_selector('.clip.video')
    export_mp4(page, tmp / 'flow7-wide.mp4', size='1080')
    page.select_option('#ratio', 'tall')
    export_mp4(page, tmp / 'flow7-tall.mp4', size='1080')
    browser.close()

    assert not errors, errors
    movies = ['flow1.mp4', 'flow2.mp4', 'flow3.mp4', 'flow4.mp4', 'flow5.mp4', 'flow6-srt.mp4']
    if txt_imported:
        movies.append('flow6-txt.mp4')
    for name in movies:
        info = probe(tmp / name)
        assert 'h264' in info, (name, info)
    wide = probe(tmp / 'flow7-wide.mp4')
    tall = probe(tmp / 'flow7-tall.mp4')
    assert '"width": 1920' in wide and '"height": 1080' in wide and 'aac' in wide and 'LC' in wide, wide
    assert '"width": 1080' in tall and '"height": 1920' in tall and 'aac' in tall and 'LC' in tall, tall
    for movie in (tmp / 'flow7-wide.mp4', tmp / 'flow7-tall.mp4'):
        data = movie.read_bytes()
        assert 0 <= data.find(b'moov') < data.find(b'mdat'), movie
print('Sample studio flows passed.')
