"""End-to-end wire tests. Python is only the test client."""
import json
import os
from pathlib import Path
import select
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
TARGET = Path(os.environ.get("TAKE_ONE_TARGET", ROOT / "studio/target")).resolve()
SERVER = TARGET / "take-one-mcp"
HELLO = {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}
STUB = """#!/usr/bin/env python3
from pathlib import Path
import sys, json
args = sys.argv[1:]
assert args[-2] == "--project"
root = Path(args[-1])
with (root / 'calls.txt').open('a') as file:
    print(json.dumps(args), file=file)
if args[0] in ("still", "export"):
    path = Path(args[1])
    assert path.parent == root
    if (root / 'omit').exists():
        sys.exit(0)
    with path.open("xb") as f:
        f.write(b"fixture")
if (root / 'fail').exists():
    print("fixture failure", file=sys.stderr)
    sys.exit(2)
if args[0] in ("move", "trim", "add", "set"):
    if (root / "open-editor").exists():
        (root / "pending").write_text(json.dumps(args))
    else:
        # The actual editor uses an atomic sibling rename when closed.
        temp = root / "saved.json"
        temp.write_bytes((root / "project.json").read_bytes())
        temp.replace(root / "project.json")
if args[0] == "save":
    pending = json.loads((root / "pending").read_text())
    payload = json.loads((root / "project.json").read_text())
    clip = next(c for c in payload["clips"] if c["id"] == pending[1])
    clip["controls"]["Line1"] = pending[2].split("=", 1)[1]
    clip["controls"]["Line2"] = ""
    (root / "project.json").write_text(json.dumps(payload))
print('ok')
"""


class TestServer(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(prefix="take one ")
        self.addCleanup(work.cleanup)
        self.project = Path(work.name).resolve() / "test project"
        self.project.mkdir()
        self.manifest = self.project / "project.json"
        shutil.copyfile(ROOT / "examples/Narrate/project.json", self.manifest)
        self.editor = Path(work.name) / "mock editor"
        self.editor.write_text(STUB)
        self.editor.chmod(0o700)
        self.log = self.project / "calls.txt"

    def read(self):
        self.assertTrue(select.select([self.proc.stdout], [], [], getattr(self, "timeout", 5))[0],
                        "server did not reply")
        raw = self.proc.stdout.readline()
        self.assertTrue(raw, "server closed without a response")
        return json.loads(raw)

    def send(self, obj):
        self.proc.stdin.write(json.dumps(obj) + "\n")
        self.proc.stdin.flush()

    def request(self, method, params):
        self.seq += 1
        self.send({"jsonrpc": "2.0", "method": method, "id": self.seq, "params": params})
        reply = self.read()
        self.assertEqual(self.seq, reply["id"])
        return reply

    def start(self, trusted=False):
        args = [SERVER, "--project", self.project]
        if trusted:
            args += ["--trusted", self.editor]
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.addCleanup(self.close)
        self.seq = 0
        hello = self.request("initialize", HELLO)["result"]
        self.assertEqual("take-one", hello["serverInfo"]["name"])
        self.assertIn("tools", hello["capabilities"])
        self.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        return {t["name"] for t in self.request("tools/list", {})["result"]["tools"]}

    def close(self):
        try:
            self.proc.stdin.close()
            self.assertEqual(0, self.proc.wait(timeout=5))
        finally:
            if self.proc.poll() is None:
                self.proc.kill()
                self.proc.wait()
            self.proc.stdout.close()

    def call(self, name, fail=False, **kwargs):
        reply = self.request("tools/call", {"name":name, "arguments":kwargs})
        if "error" in reply:
            self.assertTrue(fail, reply)
            return reply["error"]["message"]
        result = reply["result"]
        self.assertEqual(fail, result.get("isError", False), result)
        return result["content"][0]["text"]

    def test_read_only(self):
        self.assertEqual({"timeline", "captions"}, self.start())
        self.assertEqual(1080, json.loads(self.call("timeline"))["width"])
        lines = json.loads(self.call("captions"))
        self.assertEqual(8, len(lines))
        self.assertEqual("See that truck on the right?", lines[0]["text"])
        self.call("move_clip", fail=True, id="cc-1", at=4)
        self.call("export_video", fail=True)
        self.assertFalse(self.log.exists())

    def test_settings(self):
        self.editor.chmod(0o600)
        for args in [
            [], ["--project", "relative"], ["--project", "/"],
            ["--project", self.project, "--trusted"],
            ["--project", self.project, "--trusted", self.editor],
            ["--project", self.project, "--trusted", self.project],
            ["--project", self.project, "--trusted", self.project / "missing"],
            ["--project", self.project, "--editor", self.editor],
            ["--project", self.project / "missing"],
        ]:
            p = subprocess.run([SERVER, *args], input="", text=True, capture_output=True, timeout=4)
            self.assertEqual(2, p.returncode, (args, p.stderr))
            self.assertEqual("", p.stdout)
            self.assertNotEqual("", p.stderr)

    def test_flushes_live_editor(self):
        (self.project / "open-editor").touch()
        self.start(True)
        self.call("set_caption", id="cc-1", text="Now updated.")
        self.assertEqual("Now updated.", json.loads(self.call("captions"))[0]["text"])
        self.assertEqual(["set", "save"], [json.loads(r)[0] for r in self.log.read_text().splitlines()])

    @unittest.skipUnless(shutil.which("codex"), "requires the Codex CLI")
    def test_codex_connect(self):
        # Give the real Codex CLI its own config directory and demo project.
        home = self.project.parent / "codex home"
        repo = self.project.parent / "Take One"
        target = repo / "studio/target"
        target.mkdir(parents=True)
        shutil.copy2(self.editor, target / "bloodline")
        shutil.copy2(SERVER, target / SERVER.name)
        (repo / "mcp").mkdir()
        shutil.copy2(ROOT / "mcp/connect.sh", repo / "mcp/connect.sh")
        example = repo / "examples/Narrate"
        (example / "media").mkdir(parents=True)
        shutil.copy2(self.manifest, example / "project.json")
        (example / "clips").mkdir()
        for name in ("guide.srt", "script.txt", "clips/caption.blood", "clips/field.blood", "clips/status.blood"):
            (example / name).write_text("fixture")
        (example / "media/personal.mov").write_bytes(b"local capture")
        env = dict(os.environ, CODEX_HOME=str(home), TAKE_ONE_TARGET=str(target))

        def run(args, expect=True):
            p = subprocess.run(args, cwd=repo, env=env, input="", text=True,
                               capture_output=True, timeout=15)
            self.assertEqual(expect, p.returncode == 0, (p.stdout, p.stderr))
            return p.stdout

        connect = ["bash", "mcp/connect.sh"]
        info = ["codex", "mcp", "get", "take-one", "--json"]
        run(connect + ["--demo"])
        old = json.loads(run(info))["transport"]
        self.assertEqual("stdio", old["type"])
        self.assertEqual("--project", old["args"][0])
        self.assertEqual(2, len(old["args"]))
        self.assertEqual(repo / "projects", Path(old["args"][1]).parent)
        demo = Path(old["args"][1])
        self.assertTrue((demo / "project.json").exists())
        self.assertTrue((demo / "clips/field.blood").exists())
        self.assertEqual([], list((demo / "media").iterdir()))
        edit = connect + ["--project", str(self.project), "--trusted"]
        run(edit, expect=False)
        run(edit + ["--replace", "--trusted"], expect=False)
        run(connect + ["--demo", "--trusted=yes", "--replace"], expect=False)
        run(connect + ["--project", str(home), "--replace"], expect=False)
        self.assertEqual(old, json.loads(run(info))["transport"])
        run(edit + ["--replace"])
        new = json.loads(run(info))["transport"]
        self.assertEqual(["--project", str(self.project), "--trusted", str(target / "bloodline")], new["args"])
        self.assertEqual(str(target / SERVER.name), new["command"])
        run(["codex", "mcp", "remove", "take-one"])

    def test_validated_argv(self):
        self.assertEqual({"timeline", "captions", "move_clip", "trim_clip", "set_caption",
                          "add_voiceover", "mute_clip", "reframe_clip",
                          "check_project", "render_still", "export_video"}, self.start(True))
        self.call("check_project")
        self.call("move_clip", id="cc-1", at=0.25)
        self.call("trim_clip", id="cc-1", start=0.1, end=1.6)
        text = "தமிழ் & $HOME = test; --project /somewhere"
        self.call("set_caption", id="cc-1", text=text)
        for name, ext, args in [("render_still",".png",{"at":1.5}), ("export_video",".mp4",{})]:
            out = Path(self.call(name, **args).splitlines()[0])
            self.assertEqual(self.project, out.parent)
            self.assertEqual(ext, out.suffix)
            self.assertTrue(out.exists())
        entries = [json.loads(row) for row in self.log.read_text().splitlines()]
        for args in entries:
            self.assertEqual(args[-2:], ["--project", str(self.project)])
        self.assertEqual(["check"], entries[0][:-2])
        self.assertEqual(["move","cc-1","--at","0.25"], entries[1][:-2])
        self.assertEqual(["trim","cc-1","--start","0.1","--end","1.6"], entries[2][:-2])
        self.assertEqual(["set","cc-1","Line1="+text,"Line2=","Timings="], entries[3][:-2])
        self.assertEqual("still", entries[4][0])
        self.assertEqual("export", entries[5][0])

    def test_refusal(self):
        self.start(True)
        self.call("set_caption", fail=True, id="cc-1", text="x" * 181)
        self.call("set_caption", fail=True, id="cc-1", text="malformed\x1f--project")
        self.call("set_caption", fail=True, id="cc-1", text=" ", highlight="hi")
        self.call("set_caption", fail=True, id="frame", text="change")
        self.call("move_clip", fail=True, id="--project", at=1)
        self.call("move_clip", fail=True, id="cc-1", at=-1)
        self.call("move_clip", fail=True, id="cc-1", at=2, project="/tmp")
        self.call("trim_clip", fail=True, id="cc-1", start=1.5, end=0.3)
        self.call("render_still", fail=True, at=1, path="../oops")
        self.call("export_video", fail=True, output="file.mp4")
        self.assertFalse(self.log.exists())
        self.manifest.write_text("bad json")
        self.call("timeline", fail=True)
        self.manifest.unlink()
        self.manifest.symlink_to(self.editor)
        self.call("captions", fail=True)

    def test_audio_and_framing(self):
        # Simulate adding ordinary footage to the generated animation.
        manifest = json.loads(self.manifest.read_text())
        manifest["clips"][0]["src"] = "media/sample.mp4"
        self.manifest.write_text(json.dumps(manifest))
        self.start(True)
        media = self.project / "media"
        media.mkdir()
        (media / "voice one.m4a").write_bytes(b"test")
        (media / "linked.m4a").symlink_to(self.editor)
        for file in ["../secret.m4a", "linked.m4a", "fake.blood", "missing.wav"]:
            self.call("add_voiceover", fail=True, file=file, at=0)
        self.call("reframe_clip", fail=True, id="frame", scale=1.2, x=0, y=30)
        self.call("mute_clip", fail=True, id="frame", muted="true")
        self.assertFalse(self.log.exists())
        self.call("add_voiceover", file="voice one.m4a", at=0)
        self.call("mute_clip", id="recording", muted=True)
        self.call("reframe_clip", id="recording", scale=1.2, x=-25, y=30)
        voice, mute, crop = [json.loads(row)[:-2] for row in self.log.read_text().splitlines()]
        self.assertEqual(["add", str(media / "voice one.m4a"), "--at", "0", "--track", "back"], voice)
        self.assertEqual(["set", "recording", "muted=true"], mute)
        self.assertEqual(["set", "recording"], crop[:2])
        self.assertEqual({"scale":1.2, "x":-25, "y":30}, {k:float(v) for k,v in (a.split("=") for a in crop[2:])})

    def test_emphasis(self):
        p = json.loads(self.manifest.read_text())
        p["clips"][2]["controls"] = {"Line1":"A truck", "Highlight":"truck"}
        self.manifest.write_text(json.dumps(p))
        self.start(True)
        self.call("set_caption", fail=True, id="cc-1", text="See it", highlight="truck")
        self.call("set_caption", id="cc-1", text="A machine", highlight="machine")
        self.assertEqual("Highlight=machine", json.loads(self.log.read_text())[3])

    def test_errors_and_recovery(self):
        self.start(True)
        self.proc.stdin.write("bad json\n")
        self.proc.stdin.flush()
        self.assertEqual(-32700, self.read()["error"]["code"])
        (self.project / "omit").touch()
        self.call("export_video", fail=True)
        (self.project / "fail").touch()
        self.assertIn("fixture failure", self.call("check_project", fail=True))
        self.assertEqual(8, len(json.loads(self.call("captions"))))

    @unittest.skipUnless(os.getenv("TAKE_ONE_NATIVE_TEST") == "1", "requires the native macOS editor")
    def test_mac_render(self):
        self.timeout = 560
        self.editor = TARGET / "bloodline"
        shutil.copytree(ROOT / "examples/Narrate", self.project, dirs_exist_ok=True)
        for name in ("library", "films"):
            (self.project / name).mkdir(exist_ok=True)
        self.start(True)
        self.call("set_caption", id="cc-1", text="Look at that truck.")
        self.assertEqual("Look at that truck.", json.loads(self.call("captions"))[0]["text"])
        self.call("check_project")
        image = Path(self.call("render_still", at=0.6).splitlines()[0])
        self.assertEqual(b"\x89PNG", image.read_bytes()[:4])
        video = Path(self.call("export_video").splitlines()[0])
        with video.open("rb") as f:
            self.assertIn(b"ftyp", f.read(48))


if __name__ == "__main__":
    unittest.main(verbosity=2)
