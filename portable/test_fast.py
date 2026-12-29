#!/usr/bin/env python3
"""Independent native MP4/cache tests. FFmpeg and FFprobe are observers only."""
import hashlib
import json
import os
import pathlib
import re
import struct
import subprocess
import tempfile
import unittest
import wave

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXE = pathlib.Path(os.environ.get("TAKE_ONE_TARGET", ROOT/"studio/target")).resolve()/"take-one-render"

class NativeFast(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(prefix="takeone-native-")
        self.addCleanup(d.cleanup)
        self.work = pathlib.Path(d.name)
        for name,text in (("a.txt","0 1000 First\n1000 2000 Last\n"),
                          ("b.txt","0 1000 First\n1000 2000 Changed\n")):
            (self.work/name).write_text(text)

    def render(self,name,*args,ok=True):
        proc=subprocess.run([EXE,name,*args],cwd=self.work,env={"PATH":"/nonexistent"},
                            capture_output=True,text=True,timeout=180)
        self.assertEqual(proc.returncode==0,ok,proc.stderr)
        return proc.stderr

    def digest(self,name):
        with (self.work/name).open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()

    def inspect(self,name,width,height,seconds):
        data=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",str(self.work/name)]))
        v=data["streams"][0]
        self.assertEqual((v["codec_name"],v["width"],v["height"],v["r_frame_rate"],int(v["nb_frames"])),
                         ("h264",width,height,"30/1",30*seconds))
        self.assertAlmostEqual(float(v["duration"]),seconds,places=3)
        subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(self.work/name),"-f","null","-"],check=True)
        return data

    def test_hd_mp4_cache_and_caption_invalidation(self):
        args=("--seconds","2","--hd","--captions","a.txt")
        self.render("serial.mp4",*args,"--serial")
        self.assertIn("rendered=60 reused=0",self.render("cold.mp4",*args,"--cache","cache"))
        self.assertEqual(self.digest("cold.mp4"),self.digest("serial.mp4"))
        self.assertIn("rendered=0 reused=60",self.render("warm.mp4",*args,"--cache","cache"))
        self.assertEqual(self.digest("cold.mp4"),self.digest("warm.mp4"))
        self.assertIn("rendered=30 reused=30",self.render("edited.mp4","--seconds","2","--hd","--captions","b.txt","--cache","cache"))
        self.render("fresh.mp4","--seconds","2","--hd","--captions","b.txt","--serial")
        self.assertEqual(self.digest("fresh.mp4"),self.digest("edited.mp4"))
        self.assertNotEqual(self.digest("cold.mp4"),self.digest("edited.mp4"))
        self.inspect("warm.mp4",1920,1080,2)
        self.inspect("edited.mp4",1920,1080,2)
        for path in (self.work/"cache").glob("*.frame"):
            path.write_bytes(b"corrupt")
        self.assertIn("rendered=60 reused=0",self.render("recovered.mp4",*args,"--cache","cache"))
        self.assertEqual(self.digest("serial.mp4"),self.digest("recovered.mp4"))

    def test_compressed_gops_deterministic_and_cache_modes_separate(self):
        args=("--seconds","2","--hd","--captions","a.txt","--cache","cache")
        self.assertIn("rendered=60 reused=0",self.render("exact.mp4",*args))
        self.assertIn("rendered=60 reused=0",self.render("compressed.mp4",*args,"--compressed"))
        self.assertIn("rendered=0 reused=60",self.render("warm.mp4",*args,"--compressed"))
        self.assertEqual(self.digest("compressed.mp4"),self.digest("warm.mp4"))
        self.assertIn("rendered=0 reused=60",self.render("exact-warm.mp4",*args))
        self.assertEqual(self.digest("exact.mp4"),self.digest("exact-warm.mp4"))
        self.render("serial.mp4","--seconds","2","--hd","--captions","a.txt","--compressed","--serial")
        self.assertEqual(self.digest("serial.mp4"),self.digest("compressed.mp4"))
        self.assertLess((self.work/"compressed.mp4").stat().st_size,(self.work/"exact.mp4").stat().st_size)
        self.assertIn("rendered=30 reused=30",self.render("edited.mp4","--seconds","2","--hd","--captions","b.txt","--cache","cache","--compressed"))
        self.render("fresh.mp4","--seconds","2","--hd","--captions","b.txt","--compressed","--serial")
        self.assertEqual(self.digest("fresh.mp4"),self.digest("edited.mp4"))
        self.assertNotEqual(self.digest("warm.mp4"),self.digest("edited.mp4"))
        self.inspect("compressed.mp4",1920,1080,2)
        self.inspect("edited.mp4",1920,1080,2)
        # Compare decoded frames using independent FFmpeg test filters. A
        # decoder error or frame mismatch is rejected above rather than
        # hidden by a single quality score.
        process=subprocess.run(["ffmpeg","-v","info","-xerror","-i",str(self.work/"exact.mp4"),
                       "-i",str(self.work/"compressed.mp4"),"-filter_complex",
                       "[0:v]split[a][b];[1:v]split[c][d];[a][c]psnr[p];[b][d]ssim[s]",
                       "-map","[p]","-map","[s]","-f","null","-"],capture_output=True,text=True,check=True)
        psnr=float(re.search(r"average:([\d.]+|inf)",process.stderr).group(1))
        ssim=float(re.search(r"All:([\d.]+)",process.stderr).group(1))
        self.assertGreater(psnr,35)
        self.assertGreater(ssim,0.97)
        self.render("invalid.mov","--compressed",ok=False)
        self.assertFalse((self.work/"invalid.mov").exists())

    def test_compressed_vertical_and_lossless_wav_audio(self):
        stereo=struct.pack("<hh",2048,-2048)*48000
        with wave.open(str(self.work/"a.wav"),"wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(48000); w.writeframes(stereo)
        self.render("compact.mp4","--vertical","--hd","--seconds","1","--voice","a.wav","--compressed")
        probe=self.inspect("compact.mp4",1080,1920,1)
        self.assertEqual(probe["streams"][1]["codec_name"],"alac")
        decoded=subprocess.check_output(["ffmpeg","-v","error","-i",str(self.work/"compact.mp4"),"-map","0:a","-f","s16le","-"])
        self.assertEqual(decoded,stereo)

    def test_vertical_and_exact_wav_audio(self):
        stereo=struct.pack("<hh",2048,-2048)*48000
        with wave.open(str(self.work/"a.wav"),"wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(48000); w.writeframes(stereo)
        self.render("wide.mp4","--both","--hd","--seconds","1","--voice","a.wav")
        for name,w,h in (("wide.mp4",1920,1080),("wide-vertical.mp4",1080,1920)):
            probe=self.inspect(name,w,h,1)
            self.assertEqual(probe["streams"][1]["codec_name"],"alac")
            decoded=subprocess.check_output(["ffmpeg","-v","error","-i",str(self.work/name),"-map","0:a","-f","s16le","-"])
            self.assertEqual(decoded,stereo)

    def test_reject_existing_pair_and_incompatible_benchmark(self):
        (self.work/"out-vertical.mp4").write_bytes(b"keep")
        self.render("out.mp4","--both",ok=False)
        self.assertFalse((self.work/"out.mp4").exists())
        self.assertEqual((self.work/"out-vertical.mp4").read_bytes(),b"keep")
        self.render("invalid.mp4","--benchmark-bars","--hd","--vertical",ok=False)
        self.assertFalse((self.work/"invalid.mp4").exists())

if __name__=="__main__": unittest.main(verbosity=2)
