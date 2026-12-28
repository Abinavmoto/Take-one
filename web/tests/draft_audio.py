"""Exercise restored interview clips with real WebCodecs, Blood pause
detection and audio playback. The first pass uses deterministic caption
timings. For actual recognition, supply the pinned English pack and jfk.wav
in speech-dir. Optionally pass the video from web/tests/interview_fixture.sh.
CHROMIUM=/path/to/chromium python3 web/tests/draft_audio.py [speech-dir [two.webm]]
Requires Python Playwright, FFmpeg with VP8/Opus and a Chromium browser.
"""
import math
import os
import struct
import sys
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fixture(folder):
    # The first hour of black video is cheap. Put a real, timestamped
    # soundtrack at minute 60. The chirps follow tests/web/audio_studio.py.
    wav = Path(folder) / 'signals.wav'
    source = Path(folder) / 'interview.webm'
    pcm = bytearray(16 * 8000 * 2)
    for start in [4, 7, 11]:
        for j in range(8000):
            t = 1 + j / 8000
            phase = 2 * math.pi * (120 + 6*t) * t
            sample = sum(math.sin(phase*k) / (1+abs(k-6)) for k in range(1, 19))
            struct.pack_into('<h', pcm, 2*(8000*start+j), round(512*sample))
    with wave.open(str(wav), 'wb') as out:
        out.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        out.writeframes(pcm)
    run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=64x64:r=1:d=3616',
         '-itsoffset', '3600', '-i', wav, '-c:v', 'libvpx', '-threads', '1',
         '-c:a', 'libopus', '-ar', '48000', source], check=True)
    return source


def frames(stamp):
    h, m, s, f = map(int, stamp.split(':'))
    return ((h*60+m)*60+s)*30+f


def english(page, folder, movie):
    # Run the production engine with locally selected pack files. Save the
    # real cross-hour clip, then reload so the preview buffer starts empty.
    page.unroute('**/transcribe-engine.js')
    external = []
    page.on('request', lambda r: external.append(r.url) if r.url.startswith('https:') else None)
    page.route('https://**/*', lambda route: route.abort())
    page.reload()
    page.evaluate("document.body.innerHTML='<input type=file>'")
    page.set_input_files('input', movie)
    page.evaluate("""async()=>{
      const {ingest,save}=await import('./media.js')
      const {make,project}=await import('./edit.js')
      const {fingerprint}=await import('./interview-store.js')
      const a=await ingest(document.querySelector('input').files[0])
      const p=project(false),off=3595*30,len=11*30
      a.interviewDigest=await fingerprint(a.blob)
      p.interview={id:'english',digest:a.interviewDigest}
      p.shortSource={src:a.id,first:off,last:off+len}
      p.tracks[2].clips=[make('video',a.name,15,len,{src:a.id,max:a.len,off,volume:0})]
      await save(p)
    }""")
    page.reload()
    page.evaluate("""async()=>{
      document.body.innerHTML='<dialog></dialog>'
      const {restore}=await import('./media.js')
      const {transcribePanel}=await import('./transcribe.js')
      const p=await restore(),modal=document.querySelector('dialog')
      const start=AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start=function(when,off,len){
        const peak=this.buffer.getChannelData(0).subarray(off*48000,(off+len)*48000).some(v=>Math.abs(v)>.01)
        window.heard={off:Math.round(off*30),len:Math.round(len*30),peak}
        this.addEventListener('ended',()=>heard.ended=true)
        return start.call(this,when,off,len)
      }
      window.draft=p
      transcribePanel({p,f:15,modal,selected:p.tracks[2].clips[0],commit:fn=>fn(),
        title:(title,html)=>{modal.innerHTML=html;if(!modal.open)modal.showModal()},
        notify:()=>{},close:()=>modal.close()})
    }""")
    page.wait_for_selector('#startTranscribe:enabled')
    page.set_input_files('#speechFiles', [folder / 'vosk.js', folder / 'model.tar.gz'])
    page.click('#startTranscribe')
    page.wait_for_selector('#transcribeReview button, #transcribeStatus', timeout=300000)
    lines = page.locator('#transcribeReview textarea').evaluate_all('xs=>xs.map(x=>x.value)')
    assert lines and 'country' in ' '.join(lines).lower(), (lines, page.locator('dialog').inner_text())
    page.locator('#transcribeReview button').first.click()
    page.wait_for_function('window.heard?.ended')
    page.click('#applyTranscription')
    heard, cues, off = page.evaluate("""()=>[heard,draft.tracks[0].clips.map(c=>[c.start,c.len]),
      draft.tracks[3].clips[0].off]""")
    assert off == 107850 and all(15 <= start < start + length <= 345 for start, length in cues)
    assert heard['off'] == 60 + cues[0][0] - 15 and heard['len'] == cues[0][1] and heard['peak']
    assert not external, external
    print('PASS offline English pack, source 59:55–60:06, caption timing and playback', cues, flush=True)


server = ThreadingHTTPServer(('127.0.0.1', 0), Local)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/docs/studio/'
with sync_playwright() as pw, TemporaryDirectory() as folder:
    source = fixture(folder)
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), timeout=120000,
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    page.set_default_timeout(90000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/transcribe-engine.js', lambda route: route.fulfill(
        content_type='text/javascript', body="""
        export async function modelCached(){return true}
        export async function recognize(sources){
          window.seen=sources.map(({clip,buffer})=>[clip.start,clip.off,buffer.length])
          return {cached:true,cues:sources.map(({clip})=>({
            start:clip.start+30,len:12,source:clip,text:'A caption.'}))}
        }"""))
    page.goto(url + 'workbench.css')
    page.evaluate("document.body.innerHTML='<input type=file>'")
    page.set_input_files('input', source)
    page.evaluate("""async()=>{
      const {ingest,save}=await import('./media.js')
      const {make,project}=await import('./edit.js')
      const {fingerprint}=await import('./interview-store.js')
      const a=await ingest(document.querySelector('input').files[0])
      if(!a.rangeAudio||a.audio||a.len<108450)throw Error('Expected an hour-plus source')
      const p=project(false)
      a.interviewDigest=await fingerprint(a.blob)
      p.interview={id:'test',digest:a.interviewDigest}
      p.shortSource={src:a.id,first:108090,last:108390}
      p.tracks[2].clips=[108090,108300].map((off,i)=>make('video',a.name,
        i?195:15,i?90:180,{src:a.id,max:a.len,off,volume:0}))
      await save(p)
    }""")
    page.reload()
    page.evaluate("""async()=>{
      document.body.innerHTML='<div id="properties"></div><dialog></dialog>'
      const {restore,media}=await import('./media.js')
      const {inspect}=await import('./inspector.js')
      const {autoPanel}=await import('./record-panel.js')
      const {transcribePanel}=await import('./transcribe.js')
      const {canUseAudio,clipAudio}=await import('./clip-audio.js')
      const p=await restore()
      const modal=document.querySelector('dialog'), selected=p.tracks[2].clips[0]
      const asset=media.get(selected.src)
      if(asset.audio||asset.interviewAudio)throw Error('Unexpected preloaded audio')
      const noop=()=>{}
      const api={p,f:15,modal,selected,esc:x=>x,commit:fn=>fn(),
        title:(title,html)=>{modal.innerHTML=html;if(!modal.open)modal.showModal()},
        pause:noop,snapshot:noop,redraw:noop,timeline:noop,notify:noop,close:()=>modal.close()}
      const start=AudioBufferSourceNode.prototype.start
      window.listened=[]
      AudioBufferSourceNode.prototype.start=function(when,off,len){
        const peak=this.buffer.getChannelData(0).subarray(off*48000,(off+len)*48000).some(v=>Math.abs(v)>.01)
        const row={off:Math.round(off*30),len:Math.round(len*30),duration:this.buffer.duration,peak}
        listened.push(row)
        this.addEventListener('ended',()=>row.ended=true)
        return start.call(this,when,off,len)
      }
      window.editor=api
      window.auto=()=>autoPanel(api)
      window.transcribe=()=>transcribePanel(api)
      media.delete(selected.src)
      if(canUseAudio(p,selected))throw Error('Missing source offered')
      transcribePanel(api)
      if(!modal.textContent.includes('relink'))throw Error('Missing relink hint')
      modal.querySelector('#cancelTranscribe').click()
      media.set(selected.src,asset)
      const original=asset.interviewDigest
      asset.interviewDigest='different'
      if(canUseAudio(p,selected)||!await clipAudio(p,[selected]).then(()=>false,e=>e.message.includes('relink')))
        throw Error('Accepted a mismatched interview')
      asset.interviewDigest=original
      if(!canUseAudio(p,selected))throw Error('Restored interview unavailable')
      if(canUseAudio({...p,interview:null},selected))throw Error('Unlinked range clip offered')
      inspect(api)
    }""")
    volume = page.locator('[data-prop="volume"]')
    # Both clips start muted. First analyse the selected clip at zero
    # gain, including the actual detector and Web Audio preview.
    assert volume.input_value() == '0'
    page.evaluate('auto()')
    assert page.locator('#sourceClip option').count() == 2
    page.click('#analyse')
    page.wait_for_selector('#pauses button, #status')
    buttons = page.locator('#pauses button')
    assert buttons.count() == 3, page.locator('dialog').inner_text()
    at = frames(buttons.nth(1).get_attribute('aria-label').split()[-1])
    assert 75 <= at < 90, at
    buttons.nth(1).click()
    page.wait_for_function('listened[0]?.ended')
    pause = page.evaluate('listened[0]')
    assert pause['duration'] == 10 and pause['off'] == 60 + at - 15 - 10
    assert pause['peak'] and 45 < pause['len'] < 90, pause
    page.click('#cancelEdit')
    volume.evaluate("el=>{el.value='.75';el.dispatchEvent(new Event('input'))}")
    assert page.evaluate('editor.selected.volume') == 0.75
    page.evaluate('transcribe()')
    assert page.locator('#transcribeTrack').is_checked()
    page.click('#startTranscribe')
    page.wait_for_selector('#transcribeReview button, #transcribeStatus')
    assert page.locator('#transcribeReview button').count() == 2, page.locator('dialog').inner_text()
    assert page.evaluate('seen') == [[15, 60, 672000], [195, 270, 672000]]
    page.locator('#transcribeReview button').last.click()
    page.wait_for_function('listened[1]?.ended')
    cue = page.evaluate('listened[1]')
    assert cue['duration'] == 14 and cue['off'] == 300 and cue['len'] == 12 and cue['peak'], cue
    page.click('#applyTranscription')
    assert page.evaluate('editor.p.tracks[0].clips.map(c=>c.start)') == [45, 225]
    assert page.evaluate('editor.p.tracks[3].clips.map(c=>[c.off,c.volume])') == [[108090,.75],[108300,0]]
    print('PASS reload, relink, volume, live pause detector, muted source, multi-clip caption timing and audition', flush=True)
    if len(sys.argv) > 1:
        pack = Path(sys.argv[1]).resolve()
        if len(sys.argv) > 2:
            movie = Path(sys.argv[2]).resolve()
        else:
            # Keep this test inexpensive by delaying a short, padded source
            # track, with the real reference speech beginning at 59:55.
            movie = Path(folder) / 'speech.webm'
            run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=64x64:r=1:d=3616',
                 '-itsoffset', '3592', '-i', pack / 'jfk.wav', '-af',
                 'aresample=48000,adelay=3000:all=1,apad=pad_dur=3',
                 '-c:v', 'libvpx', '-threads', '1', '-c:a', 'libopus', movie], check=True)
        english(page, pack, movie)
    assert not errors, errors
    browser.close()
server.shutdown()
