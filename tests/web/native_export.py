"""Actual Studio native export, independent FFmpeg decode and loopback security.

CHROMIUM=/path/to/chromium TAKE_ONE_TARGET=/path/to/built/target python3 tests/web/native_export.py
"""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import base64
import http.client
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import wave

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from interview import StudioHandler
from native_export import PROTOCOL, CAPABILITY, ENCODE, CONFIG, LOOKUP, probe


def ffmpeg(*args):
    return subprocess.check_output(["ffmpeg", "-v", "error", *map(str, args)], stderr=subprocess.STDOUT)


def verify_movie(path, expected_frames):
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]))
    streams = {s["codec_type"]: s for s in info["streams"]}
    video, audio = streams["video"], streams["audio"]
    assert (video["codec_name"], int(video["width"]), int(video["height"]), int(video["nb_frames"])) == ("h264", 640, 360, expected_frames), video
    assert (audio["codec_name"], int(audio["sample_rate"]), int(audio["channels"])) == ("alac", 48000, 2), audio
    assert abs(float(video["duration"]) - expected_frames / 30) < .04, video
    frames = ffmpeg("-i", path, "-map", "0:v", "-f", "framemd5", "-").decode()
    hashes = [line.split(",")[-1].strip() for line in frames.splitlines() if line and not line.startswith("#")]
    assert len(hashes) == expected_frames and len(set(hashes)) > 1, hashes
    pcm = ffmpeg("-i", path, "-map", "0:a", "-f", "s16le", "-")
    assert len(pcm) == expected_frames * 1600 * 2 * 2 and any(pcm), len(pcm)
    return hashes, pcm


def request(port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        response = conn.getresponse()
        return response.status, response.read()
    finally:
        conn.close()


def run():
    renderer = Path(os.getenv("TAKE_ONE_TARGET", ROOT / "studio" / "target")) / "take-one-studio-avc"
    binary = probe(renderer)
    assert binary, f"Build the native encoder before testing: {renderer}"
    handler = partial(StudioHandler, directory=str(ROOT / "docs"), native_binary=binary)
    static = partial(SimpleHTTPRequestHandler, directory=str(ROOT / "docs"))
    with TemporaryDirectory(prefix="studio-native-test-") as tmp, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, ThreadingHTTPServer(("127.0.0.1", 0), static) as web, sync_playwright() as pw:
        tmp = Path(tmp)
        frames = 41
        movie, voice = tmp / "synthetic.webm", tmp / "pulse.wav"
        # Generated test footage, not an external recording.
        ffmpeg("-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30", "-frames:v", frames,
               "-an", "-c:v", "libvpx", "-deadline", "realtime", "-b:v", "500k", movie)
        pcm = bytearray(frames * 1600 * 2)
        for i in range(100, 1300):
            pcm[i*2:i*2+2] = (8000 if i % 2 else -8000).to_bytes(2, "little", signed=True)
        with wave.open(str(voice), "wb") as f:
            f.setnchannels(1); f.setsampwidth(2); f.setframerate(48000); f.writeframes(pcm)
        for s in (server, web):
            Thread(target=s.serve_forever, daemon=True).start()
        port = server.server_port
        origin = f"http://127.0.0.1:{port}"
        status, payload = request(port, "GET", CAPABILITY)
        assert status == 200 and json.loads(payload)["available"]
        assert request(port, "GET", CAPABILITY, headers={"Host":"example.invalid"})[0] == 403
        base_headers = {"Origin":origin, "Content-Type":"application/octet-stream", "X-TakeOne-Native":PROTOCOL,
                        "X-TakeOne-Width":"640", "X-TakeOne-Height":"360", "X-TakeOne-Frames":"1",
                        "X-TakeOne-Alternate":"0", "X-TakeOne-Mode":"exact"}
        assert request(port, "POST", ENCODE, b"x", {**base_headers, "Origin":"https://evil.invalid"})[0] == 403
        assert request(port, "POST", ENCODE, b"x", {k:v for k,v in base_headers.items() if k!="Origin"})[0] == 403
        assert request(port, "POST", ENCODE, b"x", base_headers)[0] == 400
        assert request(port, "POST", CONFIG, b"x", base_headers)[0] == 400
        assert request(port, "POST", ENCODE, b"x", {**base_headers, "X-TakeOne-Frames":"31"})[0] == 400
        rgba=bytes(640*360*4)
        raw_status, raw_packet=request(port, "POST", ENCODE, rgba, base_headers)
        assert raw_status==200 and raw_packet
        digest=hashlib.sha256(rgba).digest()
        assert request(port, "POST", LOOKUP, digest, base_headers)==(200,raw_packet)
        assert request(port, "POST", LOOKUP, digest, {**base_headers,"X-TakeOne-Mode":"balanced"})[0]==404
        assert request(port, "POST", LOOKUP, digest, {**base_headers,"Origin":"https://evil.invalid"})[0]==403
        assert request(port, "POST", LOOKUP, b"invalid", base_headers)[0]==400
        zipped_headers={**base_headers,"X-TakeOne-Transport":"gzip"}
        packed=gzip.compress(rgba)
        assert request(port, "POST", ENCODE, packed, zipped_headers)==(200,raw_packet)
        for invalid in (packed[:-3], packed+b"extra", gzip.compress(rgba+b"x")):
            assert request(port, "POST", ENCODE, invalid, zipped_headers)[0]==422
        browser = pw.chromium.launch(headless=True,
            executable_path=os.getenv("CHROMIUM") or "/usr/local/bin/google-chrome",
            args=["--disable-dev-shm-usage", "--no-sandbox", "--disable-gpu"])
        page = browser.new_page(accept_downloads=True)
        page.add_init_script("window.showSaveFilePicker=undefined")
        page.set_default_timeout(120000)
        errors = []
        page.on("pageerror", lambda e:errors.append(str(e)))
        page.goto(origin+"/studio/")
        page.wait_for_selector("body[data-ready=true]")
        ids = page.evaluate("""async ({video,voice})=>{
          const api=window.takeone
          await api.ready
          await api.loadProject(await api.blankProject())
          const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer
          const picture=await api.importFile({name:'synthetic.webm',data:bytes(video)})
          const sound=await api.importFile({name:'pulse.wav',data:bytes(voice)})
          await api.updateClip(picture.clipId,{duration:41/30,brightness:0.92})
          await api.updateClip(sound.clipId,{start:0,duration:41/30})
          const caption=await api.addClip({kind:'text',text:'Visible caption',start:5/30,duration:23/30,highlight:'caption'})
          return {picture,sound,caption}
        }""", {"video":base64.b64encode(movie.read_bytes()).decode(),"voice":base64.b64encode(voice.read_bytes()).decode()})
        assert ids["caption"]["clipId"]
        page.click("#export")
        page.wait_for_selector("#encoder")
        assert page.input_value("#encoder") == "compact"
        page.wait_for_function("document.querySelector('#encoder option[value=native]')")
        assert page.locator("#encoder option[value=native-compressed]").count() == 1
        page.select_option("#size","360")
        page.select_option("#encoder","native")
        page.select_option("#audio","alac")
        assert "local launcher" in page.inner_text("#note")
        page.click("#run")
        page.wait_for_selector("#download")
        assert "Native Blood AVC + browser composition" in page.inner_text("#modal")
        exact = tmp / "native-ui.mp4"
        with page.expect_download() as download:
            page.click("#download")
        download.value.save_as(exact)
        page.click("#done")

        def exported(mode, path):
            result=page.evaluate("""async mode=>{
              const r=await window.takeone.export({short:360,mode,audio:'alac'})
              const bytes=new Uint8Array(r.arrayBuffer)
              let binary=''; for(let i=0;i<bytes.length;i+=32768)
                binary+=String.fromCharCode(...bytes.subarray(i,i+32768))
              return {mp4:btoa(binary),frames:r.frames,elapsed:r.elapsed,bytes:r.bytes,backend:r.backend,groups:r.nativeGroups,transport:r.nativeTransport}
            }""", mode)
            path.write_bytes(base64.b64decode(result.pop("mp4")))
            assert result["frames"] == frames, result
            if mode.startswith("native"):
                assert result["backend"] == "Native Blood AVC + browser composition" and result["groups"] == 2, result
            return result
        native = tmp / "native-api.mp4"
        native_stats = exported("native", native)
        assert native_stats["transport"]["cachedGroups"] == 2 and native_stats["transport"]["cachedFrames"] == frames, native_stats
        baseline = tmp / "browser.mp4"
        browser_stats = exported("blood", baseline)
        compressed = tmp / "compressed.mp4"
        compressed_stats = exported("native-compressed", compressed)
        reference = verify_movie(baseline, frames)
        assert verify_movie(exact, frames) == reference, "Native UI altered the exact browser-composited frames or audio"
        assert verify_movie(native, frames) == reference, "Native API altered exact video or audio"
        assert verify_movie(compressed, frames)[1] == reference[1], "Native compressed altered audio"
        ssim = subprocess.check_output(["ffmpeg", "-i", str(native), "-i", str(compressed), "-lavfi", "ssim", "-f", "null", "-"], stderr=subprocess.STDOUT).decode()
        score = float(re.search(r"All:(\d+\.\d+)",ssim).group(1))
        assert score > .93, score
        assert compressed_stats["bytes"] < native_stats["bytes"], (native_stats, compressed_stats)
        assert compressed_stats["transport"]["cachedFrames"] == 0, "Mode must invalidate cache"
        repeat = tmp / "repeat.mp4"
        repeat_stats = exported("native-compressed", repeat)
        assert repeat_stats["transport"]["cachedFrames"] == frames, repeat_stats
        assert repeat_stats["transport"]["lookupHits"] == 2 and repeat_stats["transport"]["transferBytes"] == 64, repeat_stats
        assert repeat.read_bytes() == compressed.read_bytes()
        # The caption edit is bounded to group one (frames 5–27 inclusive).
        page.evaluate("id=>window.takeone.updateClip(id,{text:'Changed caption'})", ids["caption"]["clipId"])
        edited = tmp / "edited.mp4"
        edited_stats = exported("native-compressed", edited)
        assert edited_stats["transport"]["cachedFrames"] == 11, edited_stats
        assert edited.read_bytes() != compressed.read_bytes()
        assert verify_movie(edited, frames)[1] == reference[1]
        print("native loopback and Studio UI/API decode validated", json.dumps({"native":native_stats,"browser":browser_stats,"native_compressed":compressed_stats,"ssim":score}))
        # Hosted fallback: no endpoint, no native options or silent mode swap.
        page.goto(f"http://127.0.0.1:{web.server_port}/studio/")
        page.wait_for_selector("body[data-ready=true]")
        page.click("#export")
        page.wait_for_selector("#encoder")
        page.wait_for_timeout(500)
        assert page.input_value("#encoder") == "compact"
        assert page.locator("#encoder option[value=native]").count() == 0
        page.click("#cancel")
        rejected = page.evaluate("""async ()=>{
          try{await window.takeone.export({short:360,mode:'native'});return false}
          catch(e){return /local Studio launcher/.test(e.message)}
        }""")
        assert rejected
        browser.close()
        server.shutdown(); web.shutdown()
    assert not errors, errors


if __name__ == "__main__":
    run()
