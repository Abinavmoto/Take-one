"""Make shorts dry-run fixes: caption/inset layout, highlight snap, opening
cut warning, and a readable first-frame headline.

CHROMIUM=/path/to/browser python3 tests/web/shorts_fixes.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os, subprocess, tempfile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
FIXTURES = HERE / 'fixtures'
UPLOADS = Path('/home/ubuntu/.cursor/projects/agent-repos-Take-one/uploads')
TALK_SRT = FIXTURES / 'design-for-3d-printing.srt'
VOICE_SRT = FIXTURES / 'voiceover.srt'
SCREEN = UPLOADS / 'screen_a067.mp4'
CAMERA = UPLOADS / 'camera-avatar_8094.mp4'

LAYOUT = r"""async ({wide, cam, srt, format})=>{
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const E=await import('./edit.js'), M=await import('./media.js'), C=await import('./cuts.js')
  const {insetBox}=await import('./inset.js')
  await (await import('./motion.js')).openMotion()
  const main=await M.ingest(await (await fetch(wide)).blob(),'screen.mp4')
  const camera=await M.ingest(await (await fetch(cam)).blob(),'camera.mp4')
  const cues=E.parseSRT(srt,864000).map(c=>({start:c.start,len:c.len,text:c.name}))
  const last=Math.min(main.len, camera.len, 26*E.FPS)
  const p=C.buildShort({main,cam:camera,first:0,last,ranges:[[0,last]],cues,
    format,look:'clean',screen:true,corner:'right'})
  const tall=format==='tall'
  const w=tall?540:960,h=tall?960:540
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  const g=canvas.getContext('2d',{willReadFrequently:true})
  await M.prepare(p,30);M.draw(g,p,30)
  const inset=insetBox(w,h,'right')
  const captions=p.tracks.find(t=>t.name==='Captions').clips
  check(captions.length,'No captions')
  for(const c of captions){
    const sz=c.size*Math.min(w,h)/1080*(tall?1.16:1)
    const lines=Math.max(1,Math.ceil(c.name.length/42))
    const total=lines*sz*1.42
    const cy=h*(.5+c.y/100)
    check(cy+total/2<inset.y-4,'Caption overlaps inset '+JSON.stringify({name:c.name,cy,total,insetY:inset.y,y:c.y}))
    check(cy-total/2>h*.18,'Caption climbed into the headline band '+c.y)
    const box={x:w*.07,y:cy-total/2,w:w*.86,h:total}
    const overlap=box.x<inset.x+inset.width&&inset.x<box.x+box.w&&box.y<inset.y+inset.height&&inset.y<box.y+box.h
    check(!overlap,'Caption box overlaps camera inset '+JSON.stringify({box,inset,y:c.y}))
  }
  return {y:captions[0].y,insetY:inset.y}
}"""

HIGHLIGHTS = r"""async ({srt})=>{
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const E=await import('./edit.js'), C=await import('./cuts.js')
  const cues=E.parseSRT(srt,864000).map(c=>({start:c.start,len:c.len,text:c.name}))
  const picks=await C.rankShorts(cues,30*E.FPS,{theme:'engineering',
    keywords:'3d printing, share designs, mechanical parts, manufacturing'})
  check(picks.length===5,'Expected 5 suggestions '+picks.length)
  const banned=['probably lead','see come on','as i mentioned','non -obvious','non-obvious']
  for(const pick of picks){
    const i=cues.findIndex(c=>c.start===pick.start)
    check(i>=0,'Start is not a cue boundary '+pick.start)
    check(C.thoughtStart(cues,i),'Suggestion starts mid-thought: '+pick.text)
    check(cues.some(c=>E.end(c)===pick.end),'End is not a cue boundary '+pick.end)
    for(const bad of banned)check(!pick.text.toLowerCase().startsWith(bad),'Still mid-sentence: '+pick.text)
  }
  return picks.map(p=>p.text)
}"""

HEADLINE = r"""async ({url})=>{
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const M=await import('./media.js'), C=await import('./cuts.js')
  await (await import('./motion.js')).openMotion()
  const main=await M.ingest(await (await fetch(url)).blob(),'talk.mp4')
  const last=Math.min(main.len,90)
  const p=C.buildShort({main,first:0,last,ranges:[[0,last]],
    format:'tall',look:'clean',headline:'3D printing makes physical objects portable'})
  const headline=p.tracks.find(t=>t.name==='Headline').clips[0]
  check(headline.motion?.hold,'Opening headline should stay readable')
  const view=document.createElement('canvas');view.width=540;view.height=960
  const g=view.getContext('2d',{willReadFrequently:true})
  await M.prepare(p,0);M.draw(g,p,0)
  const band=g.getImageData(40,70,460,160).data
  let bright=0
  for(let i=0;i<band.length;i+=4)if(band[i]>200&&band[i+1]>200&&band[i+2]>200)bright++
  check(bright>80,'Headline too faint at frame 0: '+bright)
  return bright
}"""

CUT = r"""async ({url, lo, hi})=>{
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const M=await import('./media.js'), A=await import('./analyze.js'), E=await import('./edit.js')
  const asset=await M.ingest(await (await fetch(url)).blob(),'cut.mp4')
  const at=await A.openingSceneCut(asset,{start:0,window:Math.round(2.5*E.FPS)})
  check(at!=null,'Opening cut was not detected')
  check(at>=lo&&at<=hi,'Cut frame out of range '+at)
  const still=await A.openingSceneCut(asset,{start:Math.min(asset.len-31, at+8),window:30})
  check(still==null,'False cut after the opening '+still)
  return at
}"""


def ffmpeg_clip(path, color, seconds):
    subprocess.check_call([
        'ffmpeg','-y','-f','lavfi','-i',f'color=c={color}:s=320x180:d={seconds}:r=30',
        '-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast',str(path)
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def ffmpeg_cut(path, dissolve=False):
    filt = '[0:v][1:v]xfade=transition=fade:duration=0.4:offset=0.8' if dissolve else '[0:v][1:v]concat=n=2:v=1:a=0'
    subprocess.check_call([
        'ffmpeg','-y',
        '-f','lavfi','-i','color=c=red:s=320x180:d=1:r=30',
        '-f','lavfi','-i','color=c=blue:s=320x180:d=2:r=30',
        '-filter_complex',filt,
        '-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast',str(path)
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    fixtures = Path(tempfile.mkdtemp(prefix='shorts-fixes-'))
    screen = fixtures/'screen.mp4'
    camera = fixtures/'camera.mp4'
    if SCREEN.exists():
        screen.write_bytes(SCREEN.read_bytes())
    else:
        ffmpeg_clip(screen, 'gray', 8)
    if CAMERA.exists():
        camera.write_bytes(CAMERA.read_bytes())
    else:
        ffmpeg_clip(camera, 'navy', 8)
    cut = fixtures/'cut.mp4'
    dissolve = fixtures/'dissolve.mp4'
    ffmpeg_cut(cut)
    ffmpeg_cut(dissolve, dissolve=True)
    voice = VOICE_SRT.read_text() if VOICE_SRT.exists() else """1
00:00:00,150 --> 00:00:02,660
This whole video studio runs in your browser.
"""
    if not TALK_SRT.exists():
        raise SystemExit('tests/web/fixtures/design-for-3d-printing.srt is required.')
    talk = TALK_SRT.read_text()

    class Files(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
        def translate_path(self, path):
            clean = path.split('?',1)[0]
            if clean.startswith('/fixtures/'):
                return str(fixtures / Path(clean).name)
            return SimpleHTTPRequestHandler.translate_path(self, path)

    handler = partial(Files, directory=str(ROOT))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or '/usr/local/bin/google-chrome',
                                    args=['--disable-dev-shm-usage','--no-sandbox'])
        page = browser.new_page(viewport={'width':1440,'height':900})
        page.set_default_timeout(120000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        origin = f'http://127.0.0.1:{server.server_port}'
        page.goto(f'{origin}/docs/studio/cuts.js')

        for fmt in ('wide','tall'):
            info = page.evaluate(LAYOUT, {
                'wide': f'{origin}/fixtures/screen.mp4',
                'cam': f'{origin}/fixtures/camera.mp4',
                'srt': voice,
                'format': fmt
            })
            print('layout', fmt, info)

        texts = page.evaluate(HIGHLIGHTS, {'srt': talk})
        print('highlights', texts)

        bright = page.evaluate(HEADLINE, {'url': f'{origin}/fixtures/screen.mp4'})
        print('headline', bright)

        at = page.evaluate(CUT, {'url': f'{origin}/fixtures/cut.mp4', 'lo': 20, 'hi': 55})
        print('cut', at)
        faded = page.evaluate(CUT, {'url': f'{origin}/fixtures/dissolve.mp4', 'lo': 24, 'hi': 55})
        print('dissolve', faded)

        # UI warning is non-blocking and offers a trim.
        page.goto(f'{origin}/docs/studio/?shorts=1')
        page.wait_for_selector('body[data-ready=true]')
        page.wait_for_selector('#shortForm')
        page.locator('#primaryAssetFile').set_input_files(str(cut))
        page.wait_for_selector('#shortForm:enabled')
        page.fill('#cutIn','0')
        page.fill('#cutOut','2.5')
        page.locator('#cutOut').dispatch_event('change')
        page.wait_for_selector('#openCutNotice:not([hidden])')
        notice = page.inner_text('#openCutText')
        assert 'opening shot changes' in notice.lower(), notice
        page.click('#trimOpening')
        assert float(page.input_value('#cutIn'))>0.5
        page.select_option('#cutLanguage','')
        page.select_option('#shortFormat','tall')
        page.locator('#shortForm section:nth-child(2) details:last-child summary').click()
        page.fill('#shortTitle','3D printing makes physical objects portable')
        if page.locator('#useAudio').is_visible():
            page.uncheck('#useAudio')
        page.click('#shortBuild')
        page.wait_for_selector('#modal', state='hidden')
        page.wait_for_timeout(400)
        assert not errors, errors
        print('shorts fixes ok')
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
