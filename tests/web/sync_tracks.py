"""Test timestamped capture, dropped packets, live audio clock and restoration.
CHROMIUM=/path/to/chromium python tests/web/sync_tracks.py
"""
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from playwright.sync_api import sync_playwright
import os

root=Path(__file__).resolve().parents[2]/'docs'/'studio'
with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root)) as server,sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage','--disable-gpu','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda e:print(e.text,flush=True))
    page.goto(f'http://127.0.0.1:{server.server_port}/capture.js',timeout=120000)
    print(page.evaluate("""async()=>{
      const {startCapture}=await import('./capture.js')
      const {media,ingest,mix,save,restore,playbackFrame,startSound,stopSound}=await import('./media.js')
      const {project,make}=await import('./edit.js')
      const check=(v,m)=>{if(!v)throw Error(m)}
      const wait=n=>new Promise(r=>setTimeout(r,n))
      const devices=navigator.mediaDevices
      devices.getUserMedia=async opts=>{
        const canvas=document.createElement('canvas')
        canvas.width=320;canvas.height=180
        const ctx=canvas.getContext('2d')
        window.timer=setInterval(()=>{
          ctx.fillStyle='hsl('+(performance.now()%360)+',60%,45%)'
          ctx.fillRect(0,0,320,180)
        },50)
        const stream=canvas.captureStream(20)
        const ac=new AudioContext({sampleRate:48000})
        const d=ac.createMediaStreamDestination()
        const osc=ac.createOscillator()
        osc.connect(d);osc.start()
        window.ac=ac
        await ac.resume()
        d.stream.getAudioTracks().forEach(t=>stream.addTrack(t))
        return stream
      }
      const rec=await startCapture({camera:true,mic:true})
      await wait(1200)
      // Block this tab's scheduler for 140ms while capture continues.
      const end=performance.now()+140
      while(performance.now()<end){}
      await wait(850)
      const tracks=await rec.stop()
      clearInterval(window.timer);await window.ac.close()
      check(tracks.length===2,'Lost input '+rec.warnings.join(' '))
      const audio=tracks.find(t=>t.kind==='voice')
      const cam=tracks.find(t=>t.kind==='camera')
      check(audio.sync&&audio.blob.type==='audio/wav','No packet clock')
      const a=await ingest(audio.blob,'voice',audio.duration,undefined,'audio')
      const v=await ingest(cam.blob,'camera',cam.duration,undefined,'video')
      const delta=Math.abs((audio.offset+a.audio.duration)-(cam.offset+cam.duration))
      check(delta<=1/48000,'Source endpoints diverged')
      const p=project(false)
      p.tracks[2].clips=[make('video','Camera',Math.round(cam.offset*30),v.len,{src:v.id})]
      p.tracks[3].clips=[make('audio','Voice',0,a.len,{src:a.id})]
      const pcm=new Int16Array(await mix(p))
      check(pcm.some(x=>Math.abs(x)>200),'No audible signal')
      startSound(p,0)
      await wait(120)
      const seen=playbackFrame(0,performance.now()-60000)
      check(seen<1800,'Ignored audio presentation clock')
      stopSound()
      await save(p)
      const restored=await restore()
      const back=new Int16Array(await mix(restored))
      check(back.length===pcm.length&&back.every((v,i)=>v===pcm[i]),'Audio changed after restoring edit')
      check([...Object.values(rec.streams)].every(s=>s.getTracks().every(t=>t.readyState==='ended')),'Device leak')
      return {seconds:a.audio.duration,deltaMs:delta*1000,signal:true,restored:true,sync:audio.sync,warnings:rec.warnings}
    }"""),flush=True)
    assert not errors,errors
    browser.close()
