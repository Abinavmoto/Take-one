"""Exercise real GPU commands on a software adapter when hardware is unavailable.
Run from the repository root with CHROMIUM set to a Chromium executable.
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
    flags=['--disable-gpu-watchdog','--disable-dev-shm-usage','--enable-unsafe-webgpu','--enable-unsafe-swiftshader']
    if os.getenv('SOFTWARE_GPU','1')=='1':
        flags+=['--use-angle=swiftshader']
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=flags)
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda e:print(e.text,flush=True))
    page.goto(f'http://127.0.0.1:{server.server_port}/gpu.js',timeout=120000)
    print(page.evaluate("""async()=>{
      const {initializeGPU,gpuStatus}=await import('./gpu.js')
      const model=await import('./model.js')
      const status=await initializeGPU({allowSoftware:true})
      if(!status.startsWith('WebGPU'))throw Error('WebGPU failed '+status)
      const c=new OffscreenCanvas(320,180),ctx=c.getContext('2d',{willReadFrequently:true})
      async function frame(t,p={},w=320,h=180){
        c.width=w;c.height=h
        const rendered=await model.modelPixels(w,h,t,p)
        if(!rendered)throw Error('GPU readback failed')
        model.paintPixels(ctx,rendered)
        const pixels=ctx.getImageData(0,0,w,h).data
        let red=0,green=0
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i]>pixels[i+2]+32)red++
          if(pixels[i+1]>pixels[i]+32)green++
        }
        if(!gpuStatus().startsWith('WebGPU'))throw Error('Unexpected fallback')
        return {red,green,pixels}
      }
      const f=await frame(0),motion=await frame(.45),v=await frame(.6,{explode:.3},180,320)
      if(Math.min(f.red,motion.red,v.red)<40)throw Error('Missing crank geometry '+gpuStatus())
      if(!f.pixels.some((x,i)=>Math.abs(x-motion.pixels[i])>5))throw Error('Missing motion')
      const mesh=model.parseOBJ('v -1 0 1\\nv -1 0 -1\\nv 1 0 -1\\nv 1 0 1\\nv 0 1.7 0\\nf 1 2 3 4\\nf 1 2 5\\nf 2 3 5\\nf 3 4 5\\nf 4 1 5')
      mesh.materials=Array(6).fill([0,.9,0,.1])
      model.setDesignResolver(()=>mesh)
      const obj=await frame(0,{design:{}})
      if(obj.green<100)throw Error('Missing custom material')
      await new Promise(r=>setTimeout(r,80))
      if(gpuStatus()!==status)throw Error('Asynchronous fallback')
      return {status,wide:f.red,tall:v.red,greenMesh:obj.green}
    }"""),flush=True)
    assert not errors,errors
    browser.close()
