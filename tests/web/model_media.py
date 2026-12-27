"""Exercise local timeline media. CHROMIUM=/path/to/browser python3 tests/web/model_media.py"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2] / 'docs' / 'studio'
TEST = r"""async ()=>{
  const M=await import('./media.js')
  const {FPS,project,make}=await import('./edit.js')
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const delay=t=>new Promise(resolve=>setTimeout(resolve,t))
  const c=document.createElement('canvas')
  c.width=160;c.height=90
  const g=c.getContext('2d',{willReadFrequently:true})
  const paint=color=>{g.fillStyle=color;g.fillRect(0,0,c.width,c.height)}
  paint('#f00')
  // Use a real browser encoder, no device permissions and no external media.
  const stream=c.captureStream(30),rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
  const parts=[]
  rec.ondataavailable=e=>parts.push(e.data)
  const done=new Promise(resolve=>{rec.onstop=resolve})
  rec.start()
  for(const color of ['#f00','#00f']){
    for(let i=0;i<14;i++){paint(color);await delay(40)}
  }
  rec.stop()
  await done
  stream.getTracks().forEach(t=>t.stop())
  const blob=new Blob(parts,{type:'video/webm'})
  const a=await M.ingest(blob,'capture.webm')
  check(a.len>10&&a.len<1800,'Unusable WebM duration '+a.len)
  const duration=a.len/FPS
  const long=await M.ingest(blob,'screen',duration+3)
  check(long.len===a.len+90,'Wall-clock duration lost')
  const tiny=await M.ingest(blob,'camera',duration+.0001)
  check(tiny.len===a.len,'Rounding error changed capture length')
  const p=project(false)
  const top=make('video','inset',0,3,{src:long.id,scale:.5,off:long.len-3})
  const bottom=make('video','main',0,3,{src:long.id})
  p.tracks[1].clips=[top];p.tracks[2].clips=[bottom]
  async function sample(p,f){
    await M.prepare(p,f)
    M.draw(g,p,f)
    const at=(x,y)=>Array.from(g.getImageData(x,y,1,1).data)
    return [at(80,45),at(10,10)]
  }
  const distinct=async p=>{
    const [inset,full]=await sample(p,2)
    check(inset[2]>190&&full[0]>190,'Overlap or held tail mismatch '+JSON.stringify([inset,full]))
  }
  await distinct(p)
  check(long.readers.length===2,'Missing independent decoder')
  top.off=0
  bottom.off=long.len-3
  const [early,late]=await sample(p,1)
  check(early[0]>190&&late[2]>190,'Second decoder did not clamp to the held tail')
  bottom.off=0
  const [sameA,sameB]=await sample(p,0)
  check(sameA[0]>190&&sameB[0]>190,'Equal source positions must match')
  check(long.readers[1].video.paused,'Unused decoder remained active')
  top.off=long.len-3
  await distinct(p)
  await M.prepare(p,0,true)
  M.stopSound()
  check(long.readers.every(r=>r.video.paused),'Live playback did not stop')

  // One second of constant-amplitude, mono signed 16-bit PCM.
  const n=48000,bytes=new Uint8Array(44+n*2),view=new DataView(bytes.buffer)
  const put=(at,text)=>bytes.set(new TextEncoder().encode(text),at)
  put(0,'RIFF');put(8,'WAVEfmt ');put(36,'data')
  for(const [i,x] of [[4,bytes.length-8],[16,16],[24,n],[28,n*2],[40,n*2]])view.setUint32(i,x,true)
  for(const [i,x] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(i,x,true)
  new Int16Array(bytes.buffer,44).fill(8192)
  const wav=new Blob([bytes],{type:'audio/wav'})
  const voice=await M.ingest(wav,'mic',1.02)
  const short=await M.ingest(wav,'other',12)
  check(voice.len===31&&short.len===30,'Audio rounding or source length lost')
  p.tracks[3].clips=[make('audio','voice',1,5,{src:voice.id,off:3,volume:.5})]
  const mix=new Int16Array(await M.mix(p))
  check(mix.length===6*3200&&mix[100]===0&&mix[4000]===4096,'Audio placement or level')
  p.tracks[3].muted=true
  check(await M.mix(p)===null,'Muted track leaked')
  await M.save(p)
  const restored=await M.restore()
  check(!long.video.getAttribute('src'),'Previous decoder not released')
  await distinct(restored)
  check(M.media.size===5,'Partial restore')
  M.clearMedia()
  check(M.media.size===0,'Failed to clear media')
  return {duration,overlap:'independent and shared offsets passed',mix:'ok',restore:'ok'}
}"""


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=ROOT)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                    args=['--disable-dev-shm-usage', '--disable-gpu',
                                          '--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(e))
        page.goto(f'http://127.0.0.1:{server.server_port}/media.js')
        print(page.evaluate(TEST))
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    run()
