"""Browser media integration tests with fake devices. No external traffic.
CHROMIUM=/path/to/chromium FSDD_DIR=/path/to/recordings python tests/web/audio_capture.py
"""
import base64
import functools
import json
import os
import pathlib
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'docs' / 'studio'
handler = functools.partial(SimpleHTTPRequestHandler, directory=ROOT)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
              '--autoplay-policy=no-user-gesture-required', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(error))
    page.goto(f'http://127.0.0.1:{server.server_port}/capture.js')
    speech_files = []
    if os.getenv('FSDD_DIR'):
        for digit in range(10):
            file = pathlib.Path(os.environ['FSDD_DIR']) / f'{digit}_theo_3.wav'
            speech_files.append(base64.b64encode(file.read_bytes()).decode('ascii'))
    analysis = page.evaluate("""async files => {
      const { detectSpeech } = await import('./autoedit.js')
      const rate = 48000
      const track = new AudioBuffer({length:60*rate, sampleRate:rate, numberOfChannels:2})
      const empty = await detectSpeech(track)
      if (empty.removed || empty.segments.length) throw Error('Silent take would have been cut')
      if (!files.length) return {silence:'ok'}
      const context = new OfflineAudioContext(1, rate, rate)
      const clips = await Promise.all(files.map(f => context.decodeAudioData(
        Uint8Array.from(atob(f),c=>c.charCodeAt(0)).buffer)))
      // Simulate a high-SNR mic recording with a quiet room floor. The voice
      // is panned hard right, a common configuration on a stereo interface.
      const right = track.getChannelData(1)
      let seed = 932
      for (let i=0; i<right.length; i++) {
        seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
        right[i] = (seed / 4294967296 - .5) * .002
      }
      const starts = Array.from({length:20}, (_,i)=>i*3+1)
      for (let i=0; i<starts.length; i++) {
        const pcm = clips[i%clips.length].getChannelData(0)
        for (let j=0; j<pcm.length; j++) right[starts[i]*rate+j] += pcm[j]
      }
      const t0 = performance.now()
      const {segments, removed} = await detectSpeech(track)
      const ms = performance.now() - t0
      const covered = starts.filter((t,i) => segments.some(s =>
        s.start <= t+.05 && s.end >= t+clips[i%clips.length].duration-.10))
      if (covered.length !== starts.length || segments.length !== starts.length || removed < 35)
        throw Error('Unexpected voice cuts ' + JSON.stringify({segments, covered}))
      return {ms, removed, speechIslands:covered.length, sampleRate:rate, duration:track.duration}
    }""", speech_files)
    print(json.dumps(analysis))
    # Exercise Chromium's real display API with the fake device flag. The
    # following simultaneous-input tests use a canvas for deterministic frames
    # and to simulate a display with optional system sound.
    display = page.evaluate("""async () => {
      const { startCapture } = await import('./capture.js')
      const wait = n => new Promise(r => setTimeout(r,n))
      const recording = await startCapture({screen:true})
      const track = recording.streams.screen.getVideoTracks()[0]
      await wait(3500)
      const [clip] = await recording.stop()
      if (track.readyState!=='ended') throw Error('Display track still live')
      const v = document.createElement('video')
      v.muted=true
      v.src=URL.createObjectURL(clip.blob)
      const event = name => Promise.race([
        new Promise((resolve,reject)=>{
          v.addEventListener(name,resolve,{once:true})
          v.onerror=()=>reject(Error(v.error.message))
        }),
        wait(15000).then(()=>{throw Error('Display '+name+' timeout')})
      ])
      await event('loadeddata')
      v.currentTime=1
      await event('seeked')
      URL.revokeObjectURL(v.src)
      if (!v.videoWidth || !v.videoHeight || v.currentTime<.5) throw Error('Cannot seek display recording')
      return {screen:[v.videoWidth,v.videoHeight],bytes:clip.blob.size,type:clip.blob.type}
    }""")
    print(json.dumps(display))
    result = page.evaluate("""async () => {
      const { startCapture } = await import('./capture.js')
      const wait = n => new Promise(r => setTimeout(r,n))
      const ok = (v,x) => { if (!v) throw Error(x) }
      const media = navigator.mediaDevices, AC = new AudioContext()
      const gum = media.getUserMedia.bind(media)
      let sharing, callback = 0
      media.getDisplayMedia = async () => { throw new DOMException('picker cancelled', 'NotAllowedError') }
      try {
        await startCapture({screen:true})
        throw Error('denied screen accepted')
      } catch(e) { ok(e.name==='NotAllowedError' && e.message.startsWith('Screen'),e.message) }
      const canvas = document.createElement('canvas')
      canvas.width = 320; canvas.height = 180
      const ctx = canvas.getContext('2d')
      const timer = setInterval(() => {
        ctx.fillStyle = 'hsl(' + (performance.now() % 360) + ',90%,40%)'
        ctx.fillRect(0,0,320,180)
      }, 34)
      // Controlled display substitute. Camera and microphone still go through
      // Chromium's device APIs, MediaStreamTracks and real MediaRecorders.
      media.getDisplayMedia = async opts => {
        sharing = canvas.captureStream(30)
        if (opts.audio) {
          const source = AC.createMediaStreamDestination()
          const osc = AC.createOscillator()
          osc.connect(source)
          osc.start(); osc.stop(AC.currentTime+3)
          sharing.addTrack(source.stream.getAudioTracks()[0])
        }
        return sharing
      }
      media.getUserMedia = async () => { throw new DOMException('denied by test', 'NotAllowedError') }
      try {
        await startCapture({screen:true, mic:true})
        throw Error('denied mic accepted')
      } catch(e) {ok(e.name==='NotAllowedError',e.message)}
      ok(sharing.getTracks().every(t=>t.readyState==='ended'),'display left live after denial')
      const abort = new AbortController()
      let resolve
      media.getUserMedia = () => new Promise(r=>{resolve=r})
      const pending = startCapture({camera:true, signal:abort.signal})
      abort.abort()
      await pending.then(()=>{throw Error('unexpected capture')}, e=>ok(e.name==='AbortError', e.message))
      const late=canvas.captureStream(10)
      resolve(late); await wait(1)
      ok(late.getTracks()[0].readyState==='ended','late permission leaked a track')
      media.getUserMedia = gum
      const recording = await startCapture({screen:true,camera:true,mic:true,systemAudio:true,onended:()=>callback++})
      const preview=document.createElement('video')
      preview.muted=true
      preview.srcObject=recording.streams.camera
      await Promise.race([preview.play(), wait(12000).then(()=>{throw Error('camera preview timeout')})])
      await wait(6500)
      ok(preview.videoWidth && preview.videoHeight, 'camera preview unavailable')
      sharing.getVideoTracks()[0].dispatchEvent(new Event('ended'))
      const stop=recording.stop()
      ok(stop===recording.stop(),'double stop')
      const clips=await stop
      ok(callback===1, 'unexpected onended count '+callback)
      ok(clips.length===4, 'lost input '+JSON.stringify(recording.warnings))
      const stats=[]
      for (const c of clips) {
        const stream=recording.streams[c.kind]
        ok(stream.getTracks().length===1,'muxed input')
        ok(stream.getTracks()[0].readyState==='ended', 'live track: '+c.kind)
        ok(c.blob.size && c.offset>=0 && c.duration>1,'size or timing')
        let decoded
        if (['camera','screen'].includes(c.kind)) {
          const v=document.createElement('video')
          v.muted=true;v.playsInline=true
          v.src=URL.createObjectURL(c.blob)
          await new Promise((resolve,reject)=>{
            v.onloadeddata=resolve;v.onerror=()=>reject(Error('video decode '+v.error.message))
            setTimeout(()=>reject(Error('video timeout')),15000)
          })
          ok(v.videoWidth && v.videoHeight,'missing frame')
          decoded=v.videoWidth+'x'+v.videoHeight
          URL.revokeObjectURL(v.src)
        } else {
          const buf=await AC.decodeAudioData(await c.blob.arrayBuffer())
          ok(buf.duration > .2,'empty audio')
          decoded=buf.duration
        }
        stats.push([c.kind,c.blob.type,c.blob.size,+c.offset.toFixed(3),decoded])
      }
      const aborted=await startCapture({mic:true})
      await wait(200)
      ok((await aborted.abort()).length===0,'abort retained data')
      ok(aborted.streams.voice.getTracks()[0].readyState==='ended','aborted mic live')
      media.getDisplayMedia=async()=>canvas.captureStream(30)
      const s=await startCapture({screen:true,systemAudio:true})
      ok(s.warnings.length===1, 'missing system audio warning')
      await s.abort()
      clearInterval(timer);await AC.close()
      return stats
    }""")
    print(json.dumps(result))
    assert not errors, errors
    browser.close()
    server.shutdown()
