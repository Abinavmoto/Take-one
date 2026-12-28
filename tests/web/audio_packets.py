"""Exercise Chromium's real AudioData -> track generator -> processor -> WAV.
CHROMIUM=/path/to/chromium python3 tests/web/audio_packets.py
This drives 30 seconds of media timestamps, independent of host wall time.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


root = Path(__file__).resolve().parents[2] / 'docs' / 'studio'
with ThreadingHTTPServer(('127.0.0.1', 0), partial(Local, directory=root)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), timeout=120000,
                                 args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_port}/sync.js', timeout=120000)
    result = page.evaluate("""async()=>{
      const {prepareCapture,packetCapture}=await import('./sync.js')
      await prepareCapture()
      const track=new MediaStreamTrackGenerator({kind:'audio'})
      const writer=track.writable.getWriter()
      let bytes=0,error
      const recorder=packetCapture(track,n=>bytes+=n,e=>error=e)
      if(!recorder)throw Error('Audio packet processor unavailable')
      const frames=480,packets=3000,rate=48000
      recorder.start(0)
      const send=i=>{
        const data=new Float32Array(frames)
        data.fill((i+1)/32768)
        data[0]=-(i+1)/32768
        return writer.write(new AudioData({timestamp:i*10000,numberOfFrames:frames,
          numberOfChannels:1,format:'f32-planar',sampleRate:rate,data}))
      }
      try{
        // The generator is synthetic. Pace its queue so this test exercises
        // the real transfer boundary without overflowing a device buffer.
        for(let i=0;i<packets-1;){
          const batch=[]
          while(batch.length<32&&i<packets-1)batch.push(send(i++))
          await Promise.all(batch)
          if(i===1024){
            const deadline=performance.now()+180
            while(performance.now()<deadline){}
          }
          const limit=performance.now()+10000
          while(bytes<i*frames*2&&!error){
            if(performance.now()>limit)throw Error('Timed out after '+i+' packets at '+bytes+' bytes')
            await new Promise(r=>setTimeout(r,1))
          }
          if(error)throw error
        }
        // Stop immediately after submitting the last packet. No callback
        // barrier here: Stop must drain the final marker itself.
        await send(packets-1)
        const {blob,sync}=await recorder.stop(30000,false)
        const samples=new Int16Array(await blob.arrayBuffer(),44)
        if(samples.length!==packets*frames||sync.missing||sync.tail||sync.offset||sync.overlap||sync.issue)
          throw Error('Incorrect endpoint or gaps: '+samples.length+' '+JSON.stringify(sync))
        for(let i=0;i<samples.length;i++){
          const marker=Math.floor(i/frames)+1
          if(samples[i]!==((i%frames===0)?-marker:marker))
            throw Error('Marker mismatch at sample '+i+' '+samples[i]+' vs '+marker)
        }
        return {samples:samples.length,last:samples.at(-1),sync}
      }finally{
        await writer.close().catch(()=>{})
        track.stop()
      }
    }""")
    assert result['sync']['packets'] == 3000, result
    assert not errors, errors
    print('PASS 30 s delivered PCM, 180 ms UI stall, sample-exact markers and immediate stop', result)
    browser.close()
    server.shutdown()
