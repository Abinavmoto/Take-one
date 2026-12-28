#!/usr/bin/env python3
"""Matched CPU-only synthetic 1080p, 30 fps, 60 s render; not an editor export.
Build both binaries first. FFmpeg/FFprobe and psutil are test-only dependencies.
The native pipeline is exact YUV; Scar uses x264 CRF 0 and CRF 14 separately.
"""
import argparse, hashlib, json, os, pathlib, platform, random, re, statistics
import subprocess, tempfile, time
import psutil

def measure(command, out, log):
    start = time.perf_counter()
    peak = 0
    with log.open("wb") as f:
        p = subprocess.Popen(command, stdout=f, stderr=subprocess.STDOUT)
        root = psutil.Process(p.pid)
        while p.poll() is None:
            try:
                processes = [root, *root.children(recursive=True)]
                rss = 0
                for proc in processes:
                    try: rss += proc.memory_info().rss
                    except (psutil.NoSuchProcess, psutil.AccessDenied): pass
                peak = max(peak, rss)
            except (psutil.NoSuchProcess, psutil.AccessDenied): pass
            time.sleep(.02)
        elapsed = time.perf_counter()-start
    if p.returncode: raise RuntimeError(log.read_text(errors="replace"))
    probe = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=codec_name,width,height,r_frame_rate,nb_frames,duration,pix_fmt", "-of", "json", str(out)]))["streams"][0]
    assert (probe["width"], probe["height"], probe["r_frame_rate"], int(probe["nb_frames"]), probe["codec_name"]) == (1920,1080,"30/1",1800,"h264"), probe
    assert abs(float(probe["duration"])-60)<.001, probe
    return {"seconds": round(elapsed,3), "bytes":out.stat().st_size,"sampled_sum_rss_bytes":peak,
            "stream":probe,"log":log.read_text(errors="replace")[-1000:]}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--takeone", required=True, type=pathlib.Path)
    ap.add_argument("--scar", required=True, type=pathlib.Path)
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--out", required=True, type=pathlib.Path)
    a=ap.parse_args()
    if a.runs<1: ap.error("--runs must be positive")
    cases=["takeone_serial","takeone_parallel","scar_crf0","scar_crf14"]
    results={k:[] for k in cases}
    with tempfile.TemporaryDirectory(prefix="takeone-scar-") as d:
        d=pathlib.Path(d)
        rng=random.Random(1208)
        for turn in range(a.runs):
            order=cases.copy(); rng.shuffle(order)
            for k in order:
                out=d/(k+".mp4");log=d/(k+".log")
                if out.exists(): out.unlink()
                if k.startswith("takeone"):
                    cmd=[str(a.takeone.resolve()),str(out),"--seconds","60","--hd","--benchmark-bars"]
                    if k.endswith("serial"):cmd+=["--serial"]
                else:
                    cmd=[str(a.scar.resolve()),"render",str(out),"--crf","0" if k.endswith("0") else "14",
                         "--preset","veryfast","--hardware-acceleration","disable","--load","full"]
                result=measure(cmd,out,log)
                results[k].append(result)
                print(k, result["seconds"],result["bytes"],result["sampled_sum_rss_bytes"],flush=True)
        assert hashlib.file_digest((d/"takeone_serial.mp4").open("rb"),"sha256").digest()==hashlib.file_digest((d/"takeone_parallel.mp4").open("rb"),"sha256").digest()
        comparisons={}
        for k in ("scar_crf0","scar_crf14"):
            # Check all frames, not screenshots. Slight colour rounding and
            # codec choices may differ even in lossless mode.
            p=subprocess.run(["ffmpeg","-hide_banner","-nostats","-i",str(d/"takeone_parallel.mp4"),"-i",str(d/(k+".mp4")),
                              "-lavfi","[0:v][1:v]ssim","-f","null","-"],capture_output=True,text=True,check=True)
            m=re.search(r"All:([\d.]+)",p.stderr)
            if not m: raise RuntimeError(p.stderr[-2000:])
            comparisons[k]=float(m.group(1))
        meta={"scene":"24 animated bars, two solid panels, moving marker; 1920x1080, 1800 frames, no audio; CPU-only",
              "machine":platform.platform(),"logical_cpus":len(os.sched_getaffinity(0)) if hasattr(os,"sched_getaffinity") else os.cpu_count(),
              "rss":"sum of process-tree RSS sampled every 20ms; shared pages may be counted more than once",
              "runs":results,"decoded_ssim_vs_takeone":comparisons,
              "medians_seconds":{k:statistics.median(r["seconds"] for r in v) for k,v in results.items()}}
        a.out.write_text(json.dumps(meta,indent=2)+"\n")
        print(json.dumps({k:meta[k] for k in ("medians_seconds","decoded_ssim_vs_takeone")},indent=2),flush=True)
if __name__=="__main__": main()
