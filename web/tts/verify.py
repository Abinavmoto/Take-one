"""Headless Chrome check for script voice-over, imported-clip transcription and MP4 export.

Serve the repository root. Optional JFK WAV path as argv[1] for the transcription half.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import os, sys, json, subprocess, time

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else '/tmp/tts-verify')
OUT.mkdir(parents=True, exist_ok=True)
JFK = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
SCRIPT = (
    'Take One can speak a product launch from a script. '
    'The voice-over stays on this device. '
    'Timed captions follow each phrase.'
)

class Local(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/docs/studio/'
requests = []

def shot(page, name):
    page.screenshot(path=str(OUT / name), full_page=False)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv('CHROMIUM', '/usr/local/bin/google-chrome'),
        headless=True,
        args=['--no-sandbox', '--disable-dev-shm-usage']
    )
    context = browser.new_context(viewport={'width': 1440, 'height': 920}, accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(180000)
    page.add_init_script('window.showSaveFilePicker=undefined')
    page.on('request', lambda r: requests.append(r.url))
    page.goto(URL)
    page.wait_for_selector('body[data-ready=true]')
    startup = [u for u in requests if any(x in u for x in ('kokoro', 'vosk', 'model_quantized', 'voice-models', 'indicconformer'))]
    assert not startup, startup
    shot(page, 'studio-startup.png')

    page.click('#tts')
    page.wait_for_selector('#ttsScript')
    page.fill('#ttsScript', SCRIPT)
    shot(page, 'voiceover-panel.png')
    t0 = time.time()
    page.click('#startTts')
    page.wait_for_selector('#ttsScript', state='detached', timeout=180000)
    page.wait_for_selector('.clip.audio')
    page.wait_for_selector('.clip.text')
    tts_s = time.time() - t0
    shot(page, 'voiceover-timeline.png')
    info = page.evaluate("""() => {
      const clips = [...document.querySelectorAll('.clip')].map(c => c.textContent.trim())
      return {clips, audio: document.querySelectorAll('.clip.audio').length, text: document.querySelectorAll('.clip.text').length}
    }""")
    print('TTS', {'seconds': round(tts_s, 2), **info}, flush=True)
    assert info['audio'] >= 1 and info['text'] >= 3

    def export_mp4(name):
        page.click('#export')
        page.wait_for_selector('#run')
        page.select_option('#size', '720')
        page.select_option('#encoder', 'compact')
        shot(page, name + '-export-panel.png')
        page.click('#run')
        page.wait_for_selector('#done', timeout=180000)
        with page.expect_download(timeout=30000) as pending:
            page.click('#download')
        path = OUT / (name + '.mp4')
        pending.value.save_as(str(path))
        shot(page, name + '-export-done.png')
        page.click('#done')
        probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)]))
        kinds = {s['codec_type']: s for s in probe['streams']}
        print('EXPORT', name, {k: {kk: kinds[k].get(kk) for kk in ('codec_name', 'profile', 'sample_rate', 'channels', 'width', 'height')} for k in kinds}, flush=True)
        assert kinds['video']['codec_name'] == 'h264'
        assert kinds['audio']['codec_name'] == 'aac'
        subprocess.check_output(['ffmpeg', '-y', '-v', 'error', '-i', str(path), '-ss', '1', '-frames:v', '1', str(OUT / (name + '-frame.png'))])
        return path

    export_mp4('voiceover')

    page.click('#file')
    page.wait_for_selector('#srt:enabled')
    with page.expect_download(timeout=15000) as pending:
        page.click('#srt')
    srt_path = OUT / 'voiceover.srt'
    pending.value.save_as(str(srt_path))
    srt = srt_path.read_text()
    print('SRT', srt.replace('\n', ' | '), flush=True)
    assert 'Take One can speak a product launch from a script.' in srt
    assert '-->' in srt
    page.keyboard.press('Escape')

    spoken = page.evaluate("""async (script) => {
      await window.takeone.ready
      const t = performance.now()
      const result = await window.takeone.speakScript(script, {voice:'af_heart'})
      return {duration: result.duration, phrases: result.phrases, cached: result.cached,
              wallMs: Math.round(performance.now()-t), clipId: result.clipId,
              captionIds: result.captionIds, frames: Math.round(result.duration*30)}
    }""", SCRIPT)
    print('SPEAK', spoken, flush=True)
    assert spoken['cached'] and len(spoken['phrases']) == 3 and spoken['duration'] > 3

    if JFK and JFK.exists():
        page.click('#file')
        page.click('#blank')
        page.click('#replace')
        page.wait_for_selector('body[data-ready=true]')
        page.set_input_files('#files', str(JFK))
        page.wait_for_selector('.clip.audio')
        page.click('#transcribe')
        page.wait_for_selector('#startTranscribe:enabled')
        shot(page, 'transcribe-panel.png')
        t1 = time.time()
        page.click('#startTranscribe')
        page.wait_for_selector('#transcribeReview textarea, #transcribeStatus:not(:empty)')
        if page.locator('#transcribeStatus').count():
            raise AssertionError(page.locator('#transcribeStatus').inner_text())
        asr_s = time.time() - t1
        lines = page.locator('#transcribeReview textarea').evaluate_all('items => items.map(x => x.value)')
        print('ASR', {'seconds': round(asr_s, 2), 'lines': lines}, flush=True)
        shot(page, 'transcribe-review.png')
        page.click('#applyTranscription')
        page.wait_for_selector('.clip.text')
        shot(page, 'transcribe-captions.png')
        headless = page.evaluate("""async () => {
          const project = await window.takeone.getProject()
          const audio = project.tracks.flatMap(t => t.clips).find(c => c.kind === 'audio')
          const t = performance.now()
          const result = await window.takeone.transcribe(audio.id, {language:'en', apply:false})
          return {cues: result.cues.map(c => c.text), words: result.words.length, ms: Math.round(performance.now()-t)}
        }""")
        print('HEADLESS_ASR', headless, flush=True)
        assert headless['words'] >= 15

        export_mp4('transcribed')
    browser.close()
server.shutdown()
print('PASS voice-over, captions, transcription and AAC MP4', flush=True)
print('ARTIFACTS', OUT, flush=True)
