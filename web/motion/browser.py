"""Run with Playwright and CHROMIUM. Set RANGE_MEDIA to exercise a local
video containing audible sound between 20 and 21.5 seconds."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import threading

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2] / 'docs'
handler = partial(SimpleHTTPRequestHandler, directory=root)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--autoplay-policy=no-user-gesture-required', '--disable-gpu'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda issue: errors.append(issue))
    page.goto(f'http://127.0.0.1:{server.server_port}/studio/motion.css')
    page.set_content('<link rel="stylesheet" href="workbench.css"><link rel="stylesheet" href="motion.css">'
                     '<canvas id="screen"></canvas><dialog id="modal"></dialog><input type="file">')
    page.evaluate(r'''async()=>{
      const {openMotion,motionPanel,renderMotion}=await import('./motion.js')
      const {renderInset}=await import('./inset.js')
      await openMotion()
      const modal=document.querySelector('#modal')
      const list=[],canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
      const api={p:{tall:false},f:320,pause(){},modal,title:(x,v)=>{modal.innerHTML=v;modal.showModal()},
        esc:x=>x,close:()=>modal.close(),notify:console.log,commit:f=>f(),put:c=>list.push(c)}
      for(const k of ['title','arrow','chart','measure','code','diagram','brand','wipe','dip']){
        await motionPanel(api)
        const el=modal.querySelector('form').elements
        el.kind.value=k
        el.kind.dispatchEvent(new Event('input',{bubbles:true}))
        if(k==='chart'){
          el.data.value='invalid'
          modal.querySelector('#motionSave').click()
          if(!modal.open)throw Error('validation')
          el.data.value='A, -3\nB, 4\nC, 2'
        }
        modal.querySelector('#motionSave').click()
        const c=list.at(-1)
        if(modal.open||!c||c.motion.kind!==k)throw Error(k+' could not be added')
        for(const [w,h] of [[960,540],[540,960]]){
          canvas.width=w;canvas.height=h
          renderMotion(ctx,w,h,c,c.len/2,{x:.34,y:.8})
          if(!ctx.getImageData(0,0,w,h).data.some(v=>v))throw Error(k+' has no pixels')
        }
        await new Promise(r=>setTimeout(r,20))
      }
      for(const inset of ['left','right']){
        const src=document.createElement('canvas')
        src.getContext('2d').fillStyle='red';src.getContext('2d').fillRect(0,0,300,150)
        ctx.clearRect(0,0,540,960)
        renderInset(ctx,540,960,{inset},src)
        if(ctx.getImageData(inset==='left'?75:460,680,1,1).data[0]!==255)throw Error(inset)
      }
      api.selected=list[2]
      await motionPanel(api,true)
      modal.querySelector('textarea[name=data]').value='Z,42'
      modal.querySelector('#motionCancel').click()
      if(!api.selected.motion.data.startsWith('A,'))throw Error('Cancel modified source clip')
    }''')
    print('Motion graphics browser checks passed')
    if os.getenv('RANGE_MEDIA'):
        page.locator('input[type=file]').set_input_files(os.environ['RANGE_MEDIA'])
        page.evaluate('''async()=>{
          const {extractAudio}=await import('./long-audio.js')
          const blob=document.querySelector('input[type=file]').files[0]
          const controller=new AbortController()
          let aborted=false
          const progress=(s,f)=>{if(f>.1)controller.abort()}
          try{await extractAudio({blob},30,45,{signal:controller.signal,progress})}
          catch(e){if(e.name==='AbortError')aborted=true;else throw e}
          if(!aborted)throw Error('Missing AbortError')
          const wav=await extractAudio({blob},30*20,45)
          const ctx=new AudioContext({sampleRate:48000})
          const clip=await ctx.decodeAudioData(await wav.arrayBuffer())
          if(clip.length!==72000||!clip.getChannelData(0).some(s=>s!==0))throw Error('Bad audio')
          await ctx.close()
        }''')
        print('Audio range and cancellation checks passed')
    assert not errors, errors
    browser.close()
    server.shutdown()
