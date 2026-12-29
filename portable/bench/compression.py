#!/usr/bin/env python3
"""Cold native exact/compressed comparisons on the same synthetic 1080p30 scenes.

FFmpeg, FFprobe and psutil are independent test/measurement tools only. Neither
native encode path uses them. No downloaded footage or music is required.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import random
import re
import statistics
import struct
import subprocess
import tempfile
import wave

from compare import measure


def quality(exact: Path, compressed: Path, frames: int):
    p = subprocess.run([
        "ffmpeg", "-hide_banner", "-nostats", "-v", "info", "-xerror",
        "-threads", "2", "-i", str(exact),
        "-threads", "2", "-i", str(compressed), "-filter_complex_threads", "2",
        "-filter_complex", "[0:v]split[a][b];[1:v]split[c][d];[a][c]psnr[p];[b][d]ssim[s]",
        "-map", "[p]", "-map", "[s]", "-progress", "pipe:1", "-f", "null", "-"
    ], capture_output=True, text=True, check=True)
    counts = re.findall(r"(?m)^frame=(\d+)$", p.stdout)
    assert counts and int(counts[-1]) == frames, p.stdout[-1000:]
    psnr = float(re.search(r"average:([\d.]+|inf)", p.stderr).group(1))
    ssim = float(re.search(r"All:([\d.]+)", p.stderr).group(1))
    return {"decoded_frames": int(counts[-1]), "psnr_db": psnr if psnr != float("inf") else "inf", "ssim": ssim}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--takeone", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--runs", type=int, default=3)
    a = ap.parse_args()
    if a.runs < 1:
        ap.error("--runs must be positive")
    exe = str(a.takeone.resolve())
    results = {}
    rng = random.Random(2812)
    with tempfile.TemporaryDirectory(prefix="takeone-compression-") as d:
        d = Path(d)
        caption = d / "captions.txt"
        caption.write_text("0 1000 First\n30000 31000 Check the crank\n59000 60000 Finish\n")
        pcm = bytearray(60 * 48000 * 4)
        for s in range(0, 60, 5):
            struct.pack_into("<hh", pcm, s * 48000 * 4, 2048, -2048)
        wav = d / "clock.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(48000)
            w.writeframes(pcm)
        for scene, fixture in (
            ("bars", ["--benchmark-bars"]),
            ("slider_crank", ["--captions", str(caption), "--voice", str(wav)]),
        ):
            modes = {"exact": [], "compressed": []}
            for _ in range(a.runs):
                order = list(modes)
                rng.shuffle(order)
                for mode in order:
                    path = d / f"{mode}.mp4"
                    path.unlink(missing_ok=True)
                    args = [exe, str(path), "--seconds", "60", "--hd", *fixture]
                    if mode == "compressed":
                        args += ["--compressed"]
                    r = measure(args, path, d / "log")
                    r.pop("log", None)
                    with path.open("rb") as f:
                        r["sha256"] = hashlib.file_digest(f, "sha256").hexdigest()
                    modes[mode].append(r)
                    print(scene, mode, r["seconds"], r["bytes"], flush=True)
            # Every repetition in a mode is a deterministic complete render.
            for mode, rs in modes.items():
                assert len(set(x["sha256"] for x in rs)) == 1, mode
                if scene == "slider_crank":
                    audio = subprocess.check_output(["ffmpeg", "-v", "error", "-xerror",
                        "-i", str(d / f"{mode}.mp4"), "-map", "0:a", "-f", "s16le", "-"])
                    assert audio == pcm
            q = quality(d / "exact.mp4", d / "compressed.mp4", 1800)
            assert q["psnr_db"] == "inf" or q["psnr_db"] > 35, q
            assert q["ssim"] > 0.97, q
            exact_bytes, compressed_bytes = (modes[k][0]["bytes"] for k in modes)
            assert compressed_bytes < exact_bytes
            results[scene] = {
                "runs": modes,
                "medians_seconds": {k: statistics.median(x["seconds"] for x in rs) for k, rs in modes.items()},
                "bytes": {"exact": exact_bytes, "compressed": compressed_bytes},
                "size_ratio": exact_bytes / compressed_bytes,
                "quality_vs_exact_decoded_yuv420": q,
                "exact_pcm_verified": scene == "slider_crank"
            }
            print(scene, q, flush=True)
    output = {
        "machine": platform.platform(),
        "logical_cpus": len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count(),
        "scenes": "Same bars and slider-crank fixtures as portable/bench; 1920x1080 30 fps 1800 frames, no cache.",
        "results": results,
    }
    a.out.write_text(json.dumps(output, indent=2) + "\n")


if __name__ == "__main__":
    main()
