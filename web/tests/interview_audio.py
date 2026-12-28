"""Generate pulse fixtures offline and exercise both local audio readers.

Run CHROMIUM=/path/to/chromium python3 web/tests/interview_audio.py from
the repo root. Requires FFmpeg with AAC, x264, VP9, Opus and Chromium
with AAC and Opus WebCodecs support. No downloads or speech packs.
"""
import os
import subprocess
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fixture(dest, video, audio, rate):
    # 500 ms of audio at the end of each two-second interval. Include a
    # final second of pure silence, plus codec delay and priming samples.
    subprocess.run([
        'ffmpeg', '-v', 'error', '-y',
        '-f', 'lavfi', '-i', 'color=size=320x180:r=3:d=15',
        '-f', 'lavfi', '-i',
        f"aevalsrc='if(gt(mod(t,2),1.5),sin(2*PI*440*t)*0.6,0)':s={rate}:d=15",
        '-threads', '1', '-c:v', video, '-c:a', audio, '-ac', '2', dest
    ], check=True)


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
threading.Thread(target=server.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    page_url = f'http://127.0.0.1:{server.server_port}/docs/studio/'
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu'])
    page = browser.new_page()
    page.goto(page_url + 'workbench.css')
    page.evaluate("document.body.innerHTML='<input type=file>'")
    for suffix, video, audio, rate in [
        ('webm', 'libvpx-vp9', 'libopus', 48000),
        ('mp4', 'libx264', 'aac', 44100)
    ]:
        path = Path(tmp) / ('source.' + suffix)
        fixture(path, video, audio, rate)
        page.locator('input').set_input_files(path)
        results = page.evaluate("""async()=>{
          const {readInterviewAudio,closeInterviewAudio}=await import('./interview-audio.js')
          const asset={blob:document.querySelector('input').files[0],len:450}
          const read=async(start,len,opts={})=>{
            const {reader,buffer}=await readInterviewAudio(asset,start,len,opts)
            if(buffer.sampleRate!==48000||buffer.length!==len*1600||buffer.numberOfChannels!==2)
              throw Error('Wrong buffer shape')
            return [reader,buffer.getChannelData(0).findIndex(v=>Math.abs(v)>.15)]
          }
          const cancel=new AbortController()
          const reading=read(0,450,{signal:cancel.signal})
          cancel.abort()
          const cancelled=await reading.then(()=>false,e=>e.name==='AbortError')
          const rows=[]
          // Out-of-order seeks, exact EOF, start and end silence, and
          // cancellation followed by a read on a fresh decoder.
          for(const [start,len] of [[0,450],[0,30],[330,120],[423,27],[33,66]])
            rows.push(await read(start,len))
          closeInterviewAudio(asset)
          const backup=await read(39,25,{playback:true})
          return {rows,cancelled,backup}
        }""")
        print(suffix, results, flush=True)
        assert results['cancelled']
        for (reader, actual), expected in zip(results['rows'], [72000, -1, 24000, -1, 19200]):
            assert reader.startswith('WebCodecs')
            assert actual == -1 if expected < 0 else abs(actual - expected) < 96
        assert results['backup'][0] == 'Playback speed'
        assert abs(results['backup'][1] - 9600) < 4800
    # A full second without timestamped packets must not be accepted as
    # a quiet interval or silently passed through the real-time fallback.
    gap = Path(tmp) / 'gap.webm'
    subprocess.run([
        'ffmpeg', '-v', 'error', '-i', Path(tmp) / 'source.webm', '-c:v', 'copy',
        '-af', "aselect='not(between(t,1,2))'", '-c:a', 'libopus', gap
    ], check=True)
    page.locator('input').set_input_files(gap)
    assert page.evaluate("""async()=>{
      const {readInterviewAudio}=await import('./interview-audio.js')
      const asset={blob:document.querySelector('input').files[0],len:450}
      return readInterviewAudio(asset,0,90).then(()=>false,e=>e.missing===true)
    }""")
    browser.close()
server.shutdown()
print('PASS')
