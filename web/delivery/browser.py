"""From repository root, CHROMIUM=/path/to/chromium python3 web/delivery/browser.py.
The default is a synthetic smoke test. DELIVERY_FRAMES=900 DELIVERY_SHORT=1080
exercises longer outputs and needs substantial CPU time and local storage.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread
import wave

import numpy as np
from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


frames = int(os.getenv('DELIVERY_FRAMES', '6'))
short = int(os.getenv('DELIVERY_SHORT', '360'))
assert 6 <= frames <= 1800 and short in [360, 720, 1080]
root = Path(__file__).resolve().parents[2] / 'docs'


def ffmpeg(*args):
    return check_output(['ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-threads', '1',
                         '-filter_threads', '1', *map(str, args)])


def fixtures(folder):
    # A blue-to-red change and a 5 ms test pulse share a known source frame.
    # The separate mic begins three frames early. Camera starts two late.
    total = 6 * frames
    for name, lead in [('source', 0), ('mic', 3)]:
        pcm = np.zeros((total + lead) * 1600, dtype='<i2')
        for f in range(frames // 2, total, frames):
            pos = (f + lead) * 1600
            pcm[pos:pos+240] = 14500
        with wave.open(str(folder / (name + '.wav')), 'wb') as f:
            f.setparams((1, 2, 48000, 0, 'NONE', 'NONE'))
            f.writeframes(pcm.tobytes())
    ffmpeg('-f', 'lavfi', '-i',
           f"color=blue:s=320x180:r=30,drawbox=c=red:t=fill:enable='gte(mod(n,{frames}),{frames//2})'",
           '-i', folder / 'source.wav', '-t', total / 30, '-c:a', 'libopus', '-c:v', 'libvpx',
           '-threads', 1, '-deadline', 'realtime', folder / 'screen.webm')
    ffmpeg('-f', 'lavfi', '-i', 'color=yellow:s=192x108:r=30', '-t', total / 30,
           '-c:v', 'libvpx', '-threads', 1, '-deadline', 'realtime', folder / 'camera.webm')


def verify(path, count, tall, camera=False):
    streams = json.loads(check_output(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', path]))['streams']
    video = next(s for s in streams if s['codec_type'] == 'video')
    audio = next(s for s in streams if s['codec_type'] == 'audio')
    size = [short, short * 16 // 9]
    assert [video['width'], video['height']] == (size if tall else size[::-1])
    assert int(video['nb_frames']) == count and video['codec_name'] == 'h264'
    assert audio['codec_name'] == 'aac' and audio['profile'] == 'LC' and abs(float(audio['duration']) - count / 30) < .001
    w, h = (54, 96) if tall else (96, 54)
    rgb = ffmpeg('-i', path, '-an', '-vf', f'scale={w}:{h}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-')
    rgb = np.frombuffer(rgb, np.uint8).reshape(count, h, w, 3)
    sound = ffmpeg('-i', path, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-')
    pcm = np.frombuffer(sound, np.float32)
    assert len(pcm) == count * 1600
    red = np.flatnonzero(rgb[:, h//2, w//2, 0] > 150)
    pulse = np.flatnonzero(pcm > .16)
    assert len(red) and len(pulse), path
    assert abs(red[0] - frames//2) <= 1 and abs(pulse[0] - frames//2*1600) <= 1600
    drift = abs(red[0] - round(pulse[0] / 1600))
    assert drift <= 1, (path, red[0], pulse[0])
    if camera:
        y, x = (71, 41) if tall else (42, 81)
        yellow = np.flatnonzero(rgb[:, y, x, 1] > 160)
        assert len(yellow) and yellow[0] == 2, yellow
        assert pulse[0] == frames//2 * 1600, 'separate mic offset'
    return int(drift)


with TemporaryDirectory() as temp, ThreadingHTTPServer(('127.0.0.1', 0),
        partial(Local, directory=root)) as server, sync_playwright() as pw:
    folder = Path(temp)
    fixtures(folder)
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1440, 'height': 940})
    page.set_default_timeout(120000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_port}/studio/?shorts=1', wait_until='commit')
    page.click('[data-tab=demo]')
    for target, name in [('primary', 'screen.webm'), ('cam', 'camera.webm'), ('mic', 'mic.wav')]:
        page.set_input_files('#' + target + 'AssetFile', folder / name)
        page.wait_for_function("id=>!!document.getElementById(id).value && !document.querySelector('#shortForm').disabled",
                               arg=target + 'Asset')
    page.fill('#cutOut', str(round(frames * 2 / 30, 3)))
    page.fill('#camOffset', '0.067')
    page.fill('#micOffset', '-0.1')
    page.wait_for_function("document.querySelector('#captureCoverage').textContent.includes('missing first 0.067')")
    page.select_option('#shortFormat', 'both')
    page.click('#shortBuild')
    page.wait_for_selector('#modal', state='hidden')
    page.wait_for_function("document.querySelector('#saveStatus').textContent==='Saved locally'")
    page.reload(wait_until='commit')
    page.wait_for_selector('body[data-ready=true]')
    assert page.locator('.clip.video').count() == 2 and page.locator('.clip.audio').count() == 1
    page.evaluate("""async short=>{
      const {readProject}=await import('./projects.js')
      const {render}=await import('./render.js')
      const {changeView}=await import('./interview-store.js')
      const {p}=await readProject()
      const lanes=Object.fromEntries(p.tracks.map(t=>[t.name,t.clips[0]]))
      if(lanes.Screen.volume||lanes.Webcam.volume||lanes.Webcam.start!==2||lanes.Microphone.off!==3)
        throw Error('Reload changed creator alignment')
      window.dir=await navigator.storage.getDirectory()
      for(const tall of [false,true]){
        changeView(p,tall)
        const file=await dir.getFileHandle('creator-'+tall+'.mp4',{create:true})
        await render(p,{short,mode:'balanced',file})
      }
    }""", short)

    def copy(name):
        with page.expect_download() as job:
            page.evaluate("""async name=>{
              const link=document.createElement('a')
              link.download=name
              link.href=URL.createObjectURL(await (await dir.getFileHandle(name)).getFile())
              link.click()
            }""", name)
        path = folder / name
        job.value.save_as(path)
        return path

    drifts = [verify(copy('creator-' + str(tall).lower() + '.mp4'), frames * 2, tall, True)
              for tall in [False, True]]
    print('PASS screen + camera + separate mic, signed offsets, reload and both views', flush=True)
    page.on('console', lambda msg: print(msg.text, flush=True) if msg.text.startswith('PASS') else None)
    receipts = page.evaluate("""async ([frames,short])=>{
      const {media}=await import('./media.js')
      const {render}=await import('./render.js')
      const {buildShort}=await import('./cuts.js')
      const {bindSource,saveDraft,put,fingerprint}=await import('./interview-store.js')
      const {outputJobs,runBatch}=await import('./interview-batch.js')
      const asset=[...media.values()].find(a=>a.name==='screen.webm')
      asset.interviewDigest=await fingerprint(asset.blob)
      const rows=[],options={short,aspect:'both',mode:'balanced'}
      for(let i=0;i<5;i++){
        const first=i*frames,last=first+frames
        const draft=buildShort({main:asset,first,last,ranges:[[first,last]],format:'both',look:'clean',
          cues:[{text:'Part '+(i+1),start:first,len:frames}]})
        draft.interview={digest:asset.interviewDigest,id:crypto.randomUUID(),length:asset.len,mode:'srt'}
        const row=await saveDraft(draft)
        await put('outputs','review/'+row.key,row.revision)
        rows.push(row)
      }
      const jobs=outputJobs(rows,options),controller=new AbortController()
      const get=async name=>(await dir.getFileHandle(name)).getFile()
      async function write(name,blob){
        const target=await (await dir.getFileHandle(name,{create:true})).createWritable()
        await target.write(blob);await target.close()
      }
      const unrelated=jobs[0].name+'.json'
      await write(unrelated,'User data')
      let renders=0
      const renderer=(p,opts)=>render(p,{...opts,onFrame:(_,i)=>{
        if(!i&&++renders===2)controller.abort()
      }})
      try{await runBatch(jobs,asset,{dir,renderer,signal:controller.signal});throw Error('Failed to cancel')}
      catch(e){if(e.name!=='AbortError')throw e}
      const initial=await runBatch(jobs,asset,{dir,renderer})
      if(renders!==11||await (await get(unrelated)).text()!=='User data')throw Error('Unsafe resume')
      console.log('PASS interrupted job 2 and resumed 9 movies')
      const paths=r=>[r.file,r.file.slice(0,-4)+'.json',r.file.slice(0,-4)+'.srt']
      const stable=initial.slice(2,8).flatMap(paths)
      const times=await Promise.all(stable.map(async name=>(await get(name)).lastModified))
      const broken=await get(initial[0].file)
      await write(broken.name,new Blob([new Uint8Array([255]),broken.slice(1)]))
      await write(paths(initial[1])[2],'Damaged subtitle')
      await dir.removeEntry(paths(initial[1])[1])
      const changed=structuredClone(rows[4].draft)
      changed.tracks[0].clips[0].name='Updated part five'
      rows[4]=await saveDraft(changed)
      try{await runBatch([jobs[8]],asset,{dir,renderer});throw Error('Used stale approval')}
      catch(e){if(!e.message.includes('approval changed'))throw e}
      await put('outputs','review/'+rows[4].key,rows[4].revision)
      const final=await runBatch(outputJobs(rows,options),asset,{dir,renderer})
      if(renders!==14||final.length!==10)throw Error('Wrong number of repairs '+renders)
      for(const [i,name] of stable.entries())if((await get(name)).lastModified!==times[i])throw Error('Rewrote '+name)
      for(const [i,r] of final.entries()){
        const [movie,json,srt]=paths(r)
        const side=JSON.parse(await (await get(json)).text())
        const draft=bindSource(side.draft,asset)
        const text=await (await get(srt)).text()
        const index=Math.floor(i/2)
        if(r.source!==asset.interviewDigest||r.ranges[0][0]!==index*frames||r.ranges[0][1]!==(index+1)*frames||
          r.revision!==rows[index].revision||side.receipt.file!==movie||draft.tall!==(r.view==='tall')||
          !text.includes(draft.tracks[0].clips[0].name))throw Error('Invalid sidecar '+movie)
        const {parseSRT}=await import('./edit.js')
        const [cue]=parseSRT(text,frames)
        if(cue.start!==0||cue.len!==frames)throw Error('Caption bounds')
      }
      console.log('PASS same-size corruption, draft change, sidecar repair and six untouched jobs')
      return final
    }""", [frames, short])
    assert len({row['file'] for row in receipts}) == 10
    for row in receipts:
        drifts.append(verify(copy(row['file']), frames, row['view'] == 'tall'))
    assert not errors, errors
    print('PASS decoded 12 Blood movies, maximum A/V displacement', max(drifts), 'frame(s)')
    browser.close()
    server.shutdown()
