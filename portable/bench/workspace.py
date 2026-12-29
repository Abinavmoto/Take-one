#!/usr/bin/env python3
"""End-to-end Studio export benchmark with original procedural video and PCM.

Test-only: FFmpeg, FFprobe, Pillow and Playwright. No external media. The
localhost Studio launcher and actual browser project are used in every run.
"""
import argparse
import base64
import json
import math
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
import wave

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

def fixture(root, seconds):
    paths = []
    for small in (False, True):
        w,h = (320,180) if small else (640,360)
        out = root / ("inset.webm" if small else "machine.webm")
        p = subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24",
            "-s",f"{w}x{h}","-r","30","-i","-","-an","-c:v","libvpx-vp9",
            "-crf","22","-b:v","0","-deadline","realtime","-cpu-used","6","-g","30",str(out)],
            stdin=subprocess.PIPE)
        try:
            for n in range(30*seconds):
                im=Image.new("RGB",(w,h),(20,25,29)); d=ImageDraw.Draw(im)
                d.rectangle((int(w*.05),int(h*.13),int(w*.95),int(h*.88)),fill=(45,53,61))
                d.rectangle((int(w*.12),int(h*.48),int(w*.88),int(h*.61)),fill=(80,88,95))
                r=h*.16;cx=w*.30;cy=h*.54;a=n*math.pi/30
                x=cx+r*math.cos(a);y=cy+r*math.sin(a);sx=w*.67+r*.4*math.cos(a)
                d.ellipse((cx-r,cy-r,cx+r,cy+r),outline=(145,156,160),width=max(1,int(h*.02)))
                d.line((cx,cy,x,y,sx,cy),fill=(235,155,70) if small else (50,210,190),
                       width=max(2,int(h*.045)))
                d.rectangle((sx-w*.05,cy-h*.08,sx+w*.05,cy+h*.08),fill=(240,165,60))
                d.rectangle((w*.06,h*.06,w*.06+w*.85*(n%30)/30,h*.09),fill=(255,90,60))
                p.stdin.write(im.tobytes())
        finally:
            p.stdin.close()
        if p.wait()!=0: raise RuntimeError("Fixture encode failed")
        paths.append(out)
    pcm=bytearray(seconds*48000*4)
    for s in range(seconds):
        struct.pack_into("<hh",pcm,(s*48000+2400)*4,12000,-12000)
    wav=root/"pulses.wav"
    with wave.open(str(wav),"wb") as f:
        f.setnchannels(2); f.setsampwidth(2); f.setframerate(48000); f.writeframes(pcm)
    return {p.name:base64.b64encode(p.read_bytes()).decode() for p in [*paths,wav]},pcm

SETUP="""async ({inputs,seconds})=>{
 const api=window.takeone; await api.ready;
 const p=await api.blankProject(); p.name='Native timeline benchmark'; await api.loadProject(p);
 const file=async(name)=>api.importFile({name,data:Uint8Array.from(atob(inputs[name]),c=>c.charCodeAt(0)).buffer});
 await file('machine.webm');
 const inset=await file('inset.webm');
 await api.updateClip(inset.clipId,{x:30,y:-25,scale:.30});
 await file('pulses.wav');
 const caption=await api.addClip({kind:'text',text:'The slider moves',time:1,
   duration:1,props:{size:52,y:35,highlight:'slider',color:'#ff594d'}});
 const q=await api.getProject();
 if(q.tracks.flatMap(t=>t.clips).filter(c=>c.kind==='video').length!==2)throw Error('Missing imported footage.');
 return caption.clipId;
}"""

def quality(ref, candidate, metric):
    q=subprocess.run(["ffmpeg","-hide_banner","-nostats","-xerror","-i",str(ref),
        "-i",str(candidate),"-lavfi",f"[0:v][1:v]{metric}","-f","null","-"],
        capture_output=True,text=True,check=True)
    m=re.search(r"All:([\d.]+)" if metric=="ssim" else r"average:([\d.]+|inf)",q.stderr)
    if not m: raise RuntimeError(q.stderr[-2000:])
    return m.group(1) if m.group(1)=="inf" else float(m.group(1))

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--native-encoder",type=Path,required=True)
    ap.add_argument("--seconds",type=int,default=6)
    ap.add_argument("--size",type=int,default=1080,choices=(360,720,1080))
    ap.add_argument("--out",type=Path,required=True)
    a=ap.parse_args()
    if not 2<=a.seconds<=60:ap.error("Use 2–60 seconds.")
    with tempfile.TemporaryDirectory(prefix="take-one-workspace-bench-") as d:
        d=Path(d)
        inputs,pcm=fixture(d,a.seconds)
        logs=(d/"server.log").open("w+")
        server=subprocess.Popen([sys.executable,str(ROOT/"scripts/interview.py"),"--studio",
            "--port","0","--no-browser","--native-encoder",str(a.native_encoder.resolve())],
            stdout=subprocess.PIPE,stderr=logs,text=True,cwd=ROOT)
        try:
            line=server.stdout.readline()
            m=re.search(r"http://127\.0\.0\.1:\d+/studio/",line)
            if not m:raise RuntimeError("Could not start the local Studio.")
            url=m.group(0); origin=urlsplit(url).netloc
            result={}
            paths={}
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),headless=True,
                    args=["--no-sandbox","--disable-gpu","--disable-dev-shm-usage",
                          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                page=browser.new_page(accept_downloads=True,viewport={"width":1440,"height":900})
                page.set_default_timeout(300000)
                errors=[]
                # DNS outside loopback is disabled. Do not intercept the
                # native binary POSTs via CDP; it would distort the benchmark.
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.goto(url);page.wait_for_selector("body[data-ready=true]")
                page.wait_for_function("window.takeone&&window.takeone.version")
                caption=page.evaluate(SETUP,{"inputs":inputs,"seconds":a.seconds})
                for label,mode,edit in (("browser_exact","blood",False),
                    ("browser_compressed","balanced",False),
                    ("native_exact","native",False),("native_compressed","native-compressed",False),
                    ("native_repeat","native-compressed",False),("native_caption_edit","native-compressed",True),
                    ("browser_caption_edit","blood",False)):
                    if edit:page.evaluate("id=>window.takeone.updateClip(id,{text:'The crank rotates'})",caption)
                    begin=time.perf_counter()
                    with page.expect_download() as download:
                        row=page.evaluate("""async ({mode,size})=>{
                          const r=await window.takeone.export({short:size,mode,audio:'alac',download:true});
                          const {blob,arrayBuffer,progress,...meta}=r;return meta;
                        }""",{"mode":mode,"size":a.size})
                    path=d/(label+".mp4"); download.value.save_as(path)
                    row["wall_seconds"]=round(time.perf_counter()-begin,3)
                    probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",str(path)]))
                    v,sound=probe["streams"][:2]
                    assert v["codec_name"]=="h264" and int(v["nb_frames"])==30*a.seconds and abs(float(v["duration"])-a.seconds)<.001
                    assert v["height"]==a.size and v["width"]==a.size*16//9 and sound["codec_name"]=="alac"
                    subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(path),"-f","null","-"],check=True)
                    actual=subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-map","0:a","-f","s16le","-"])
                    assert actual==pcm, "PCM differed from synthetic WAV."
                    row["decoded_frames"]=int(v["nb_frames"]);row["exact_pcm"]=True
                    paths[label]=path;result[label]=row
                    print(label,json.dumps(row),flush=True)
                browser.close()
                assert not errors,errors
            for label in ("browser_compressed","native_exact","native_compressed","native_repeat","native_caption_edit"):
                ref=paths["browser_caption_edit"] if label=="native_caption_edit" else paths["browser_exact"]
                result[label]["psnr_db"]=quality(ref,paths[label],"psnr")
                result[label]["ssim"]=quality(ref,paths[label],"ssim")
            assert result["native_exact"]["psnr_db"]=="inf",result["native_exact"]
            for label in ("native_compressed","native_repeat","native_caption_edit"):
                assert result[label]["ssim"]>.97,result[label]
            assert paths["native_compressed"].read_bytes()==paths["native_repeat"].read_bytes()
            a.out.write_text(json.dumps({"scene":"Two procedural VP9 video tracks, inset, one caption, stereo PCM timing pulses; real local Studio",
                "seconds":a.seconds,"size":a.size,"runs_per_condition":1,"runs":result,
                "limits":"CPU-only browser render on shared host, one observation per condition; not camera-hardware or production benchmarks."},indent=2)+"\n")
        finally:
            server.terminate()
            try:server.wait(timeout=5)
            except subprocess.TimeoutExpired:server.kill();server.wait()
            logs.close()

if __name__=="__main__":main()
