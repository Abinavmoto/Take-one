#!/usr/bin/env python3
"""Native single-scene incremental benchmark with exact synthetic timing pulses."""
import argparse, pathlib, tempfile, json, wave, struct, subprocess, hashlib
from compare import measure
ap=argparse.ArgumentParser()
ap.add_argument("--takeone", required=True, type=pathlib.Path)
ap.add_argument("--out", required=True, type=pathlib.Path)
opts=ap.parse_args()
exe=str(opts.takeone.resolve())
with tempfile.TemporaryDirectory(prefix="takeone-real-native-") as d:
 d=pathlib.Path(d)
 a=d/"captions.txt"; b=d/"edited.txt"
 a.write_text("0 1000 First\n30000 31000 Check the crank\n59000 60000 Finish\n")
 b.write_text("0 1000 First\n30000 31000 Inspect the crank\n59000 60000 Finish\n")
 pcm=bytearray(60*48000*4)
 for s in range(0,60,5): struct.pack_into("<hh",pcm,s*48000*4,2048,-2048)
 wav=d/"clock.wav"
 with wave.open(str(wav),"wb") as w: w.setnchannels(2);w.setsampwidth(2);w.setframerate(48000);w.writeframes(pcm)
 results={}; digest={}
 for k, sheet, cache in [("cold",a,True),("warm",a,True),("caption_edit",b,True),("fresh_edit",b,False)]:
  out=d/"result.mp4"
  args=[exe,str(out),"--seconds","60","--hd","--captions",str(sheet),"--voice",str(wav)]
  if cache: args+=["--cache",str(d/"cache")]
  try: results[k]=measure(args,out,d/"log")
  except Exception as e: raise RuntimeError(f"{k} failed: {e}") from e
  log=results[k]["log"]; print(k,results[k]["seconds"],results[k]["bytes"],log,flush=True)
  with out.open("rb") as f: digest[k]=hashlib.file_digest(f,"sha256").hexdigest()
  if k=="cold":
   audio=subprocess.check_output(["ffmpeg","-v","error","-i",str(out),"-map","0:a","-f","s16le","-"])
   assert audio==pcm
  if k in ("cold","caption_edit"):
   subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(out),"-f","null","-"],check=True)
  out.unlink()
 if len(results)==4:
  assert digest["cold"]==digest["warm"] and digest["caption_edit"]==digest["fresh_edit"] and digest["cold"]!=digest["caption_edit"]
  print("Full render, PCM, decoded streams, identical repeats and selective change verified",flush=True)
 for k in results: results[k].pop("log",None)
 opts.out.write_text(json.dumps({"runs":results,"sha256":digest},indent=2)+"\n")
