"""Drive Studio through window.takeone and check the exported MP4.

CHROMIUM=/path/to/chrome python3 tests/web/automation.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import base64, json, os, struct, subprocess, math

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OBJ = """# two named parts
o Base
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 4 3 7 8
f 1 4 8 5
f 2 6 7 3
o Gripper
v 2.2 -0.4 0.4
v 3.0 -0.4 0.4
v 3.0 0.4 0.4
v 2.2 0.4 0.4
v 2.2 -0.4 -0.4
v 3.0 -0.4 -0.4
v 3.0 0.4 -0.4
v 2.2 0.4 -0.4
f 9 10 11 12
f 13 16 15 14
f 9 13 14 10
f 12 11 15 16
f 9 12 16 13
f 10 14 15 11
"""

EXAMPLE = r"""async ({obj, wav})=>{
  const api = window.takeone
  if(!api) throw Error('window.takeone is missing')
  await api.ready
  if(api.version!=='1.1.0') throw Error('Unexpected API version '+api.version)
  const blank = await api.blankProject()
  blank.name = 'Arm explainer'
  await api.loadProject(blank)
  let threw = false
  try { await api.updateClip('missing', {opacity:0.5}) } catch(e) { threw = /No clip/.test(e.message) }
  if(!threw) throw Error('Missing clip should reject')
  const model = await api.importFile({data:new TextEncoder().encode(obj).buffer, name:'arm.obj'})
  if(!model.mediaId || !model.clipId) throw Error('Import did not return ids')
  if(!model.parts.includes('Gripper')) throw Error('OBJ parts missing: '+model.parts)
  const tone = Uint8Array.from(atob(wav), c=>c.charCodeAt(0))
  await api.importFile({data:tone.buffer, name:'tone.wav'})
  await api.updateClip(model.clipId, {duration:2})
  const keys = await api.setKeyframes(model.clipId, [
    {time:0, orbit:-40, tilt:12, zoom:1, x:0, y:0},
    {time:1.9, orbit:35, tilt:6, zoom:1.15, x:4, y:-2}
  ])
  if(keys.length<2) throw Error('Keyframes were not stored')
  const callout = await api.addCallout(model.clipId, {part:'Gripper', text:'Gripper', time:0, duration:2})
  const project = await api.getProject()
  const motion = project.tracks.flatMap(t=>t.clips).find(c=>c.id===callout.clipId)
  if(!motion?.motion?.part) throw Error('Callout missing from project JSON')
  const progress = []
  const result = await api.export({
    short:360, mode:'compact', audio:'aac',
    onProgress:p=>progress.push(p.processed)
  })
  if(!result.blob || !result.arrayBuffer) throw Error('Export did not return a movie')
  if(!progress.length) throw Error('Export reported no progress')
  const bytes = new Uint8Array(result.arrayBuffer)
  let binary = ''
  for(const b of bytes) binary += String.fromCharCode(b)
  return {mp4:btoa(binary), frames:result.frames, audio:result.audio, duration:result.duration,
    width:result.width, height:result.height, bytes:result.bytes, version:api.version, parts:model.parts}
}"""


def wav_tone(seconds=2, rate=48000):
    n = int(seconds * rate)
    data = bytearray(44 + n * 2)
    data[0:4] = b'RIFF'
    struct.pack_into('<I', data, 4, 36 + n * 2)
    data[8:12] = b'WAVE'
    data[12:16] = b'fmt '
    struct.pack_into('<IHHIIHH', data, 16, 16, 1, 1, rate, rate * 2, 2, 16)
    data[36:40] = b'data'
    struct.pack_into('<I', data, 40, n * 2)
    for i in range(n):
        struct.pack_into('<h', data, 44 + i * 2, int(math.sin(i * 0.05) * 8000))
    return bytes(data)


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    out = Path('/tmp/takeone-automation.mp4')
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(
            headless=True,
            executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
            args=['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu'])
        page = browser.new_page()
        page.set_default_timeout(180000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/docs/studio/')
        page.wait_for_selector('body[data-ready=true]')
        page.wait_for_function('window.takeone && window.takeone.version')
        result = page.evaluate(EXAMPLE, {'obj': OBJ, 'wav': base64.b64encode(wav_tone()).decode()})
        out.write_bytes(base64.b64decode(result['mp4']))
        browser.close()
        server.shutdown()
    if errors:
        raise SystemExit('page errors: ' + '; '.join(errors))
    probe = json.loads(subprocess.check_output(
        ['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(out)]))
    streams = {s['codec_type']: s for s in probe['streams']}
    video, audio = streams.get('video'), streams.get('audio')
    assert video and video['codec_name'] == 'h264', probe
    assert audio and audio['codec_name'] == 'aac', probe
    duration = float(probe['format']['duration'])
    assert abs(duration - result['duration']) < 0.08, (duration, result)
    assert abs(duration - 2) < 0.08, duration
    assert result['frames'] == 60, result
    print('automation', result['version'], video['codec_name'], audio['codec_name'],
          f"{duration:.3f}s", result['width'], 'x', result['height'], 'ok')


if __name__ == '__main__':
    run()
