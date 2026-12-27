"""Run with CHROMIUM=/path/to/chromium python tests/web/audio_panels.py."""
import functools
import os
import pathlib
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'docs'
handler = functools.partial(SimpleHTTPRequestHandler, directory=ROOT)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
              '--autoplay-policy=no-user-gesture-required', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(error))
    page.goto(f'http://127.0.0.1:{server.server_port}/studio/capture.js')
    page.set_content('<link rel="stylesheet" href="workbench.css"><dialog id="modal"></dialog>')
    answer = page.evaluate("""async () => {
      const {autoPanel,recordPanel}=await import('./record-panel.js')
      const {project,make,lane,all,duration,fit,track}=await import('./edit.js')
      const {media,clearMedia}=await import('./media.js')
      const p=project(false)
      const snapshots=[],notifications=[]
      const modal=document.querySelector('#modal')
      const el=sel=>modal.querySelector(sel)
      const click=sel=>el(sel).click()
      const check=(value,text)=>{if (!value) throw Error(text+' '+modal.innerText)}
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
      async function until(fn) {
        const limit=performance.now()+20000
        while(!fn()) {
          check(performance.now()<limit,'Timed out')
          await wait(25)
        }
      }
      const api={p,modal,f:15,
        title:(s,html)=>{
          modal.innerHTML='<h2></h2>'+html
          el('h2').textContent=s
          if (!modal.open) modal.showModal()
        },
        close:()=>modal.close(),
        notify:text=>notifications.push(text),
        commit:fn=>{snapshots.push(structuredClone(p));fn()},
        put:(c,name)=>{
          const t=lane(name,c.kind==='audio'?'audio':'picture')
          check(fit(t,c),'Invalid new clip')
          t.clips.push(c);p.tracks.push(t)
        }
      }
      autoPanel(api)
      click('#voiceOver')
      check(!el('#recScreen').checked && el('#recMic').checked,'Voice-over defaults')
      click('#cancelTake')
      const devices=navigator.mediaDevices
      devices.getDisplayMedia=async()=>{throw new DOMException('No','NotAllowedError')}
      recordPanel(api)
      click('#beginTake')
      await until(()=>el('#problem')?.textContent.includes('denied'))
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d')
      const timer=setInterval(()=>{
        ctx.fillStyle='hsl('+(performance.now()%360)+',50%,40%)'
        ctx.fillRect(0,0,canvas.width,canvas.height)
      },50)
      let shared
      devices.getDisplayMedia=async()=>shared=canvas.captureStream(20)
      // Controlled two-video input. audio_capture.py exercises Chromium's
      // independent fake device APIs for actual camera and microphone tests.
      const gum=devices.getUserMedia.bind(devices)
      devices.getUserMedia=async opts=>{
        const stream=await gum({audio:opts.audio})
        stream.addTrack(canvas.captureStream(20).getVideoTracks()[0])
        return stream
      }
      click('#recCamera')
      click('#beginTake')
      await until(()=>el('#finishTake'))
      check(modal.querySelectorAll('video').length===2,'Missing preview')
      await wait(3200)
      click('#finishTake')
      await until(()=>!modal.open)
      check(shared.getTracks()[0].readyState==='ended','Left screen live')
      const camera=p.tracks.find(t=>t.name==='Camera')?.clips[0]
      const screen=p.tracks.find(t=>t.name==='Screen')?.clips[0]
      check(all(p).length===3 && snapshots.length===1,'Recording commit')
      check(camera.scale<.5 && camera.start>=15 && screen.start>=15,'Camera geometry')
      check(p.tracks.indexOf(track(p,camera.id))<p.tracks.indexOf(track(p,screen.id)),'Layer order')
      clearInterval(timer)
      clearMedia()
      Object.assign(p,project(true))
      const audio=new AudioBuffer({sampleRate:48000,length:8*48000,numberOfChannels:1})
      const pcm=audio.getChannelData(0)
      for (let i=0;i<pcm.length;i++) {
        const t=(i/48000)%3
        if (t<=1 || t>=2) continue
        const phase=2*Math.PI*(120+t*6)*t
        for (let j=1;j<=18;j++) pcm[i]+=.015*Math.sin(phase*j)/(1+Math.abs(6-j))
      }
      media.set('test',{audio})
      api.selected=make('audio','<img src=x> Test',30,180,{off:15,src:'test'})
      p.tracks[3].clips.push(api.selected)
      autoPanel(api)
      check(!el('img') && el('#sourceClip').value===api.selected.id,'Source menu')
      click('#analyse')
      await until(()=>el('#apply'))
      const count=modal.querySelectorAll('#pauses input').length
      check(count>=2,'Missing pauses')
      click('#pauses button')
      click('#allPauses')
      check(el('#apply').disabled,'Applied empty cuts')
      click('#pauses input')
      check(el('#allPauses').indeterminate && !el('#apply').disabled,'Partial selection')
      click('#apply')
      check(!modal.open && snapshots.length===2,'Auto edit commit')
      check(duration(p)<360 && duration(snapshots.at(-1))===360,'Timeline shortening')
      check(p.tracks[2].clips.length===2,'Other tracks unchanged')
      check(p.tracks[2].clips[0].start===0,'Moved an earlier clip')
      check(all(p).every(c=>fit(track(p,c.id),c)),'Invalid clip after edit')
      return {count,remainingFrames:duration(p),notifications}
    }""")
    assert not errors, errors
    print(answer)
    browser.close()
    server.shutdown()
