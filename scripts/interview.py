"""Run only the local Take One Studio files on a stable loopback origin."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import argparse
import os
import webbrowser
from urllib.parse import urlsplit
from native_export import NativeExportMixin, CAPABILITY, CONFIG, ENCODE, LOOKUP, probe


class StudioHandler(NativeExportMixin, SimpleHTTPRequestHandler):
    def __init__(self, *args, native_binary=None, **kwargs):
        self.native_binary = native_binary
        super().__init__(*args, **kwargs)

    def do_GET(self):
        if self.path == CAPABILITY:
            return self.native_get()
        super().do_GET()

    def do_POST(self):
        if self.path in (ENCODE, CONFIG, LOOKUP):
            return self.native_post(self.path)
        self.native_error(404, "Unknown local endpoint.")

    def do_HEAD(self):
        if self.path.startswith(CAPABILITY):
            return self.native_error(405, "Use GET or POST.")
        super().do_HEAD()

    def send_head(self):
        # The hosted docs/index.html points to a parent website. That page
        # is outside this local server's root and would redirect to itself.
        if urlsplit(self.path).path in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/studio/")
            self.end_headers()
            return None
        return super().send_head()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--studio", action="store_true")
    parser.add_argument("--port", type=int, default=8765, help="Loopback port (0 selects a free port).")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--native-encoder", type=Path, help="Optional locally built Studio AVC binary.")
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent.parent / "docs"
    if not (directory / "studio" / "interview.js").exists():
        sys.exit("Keep this launcher with the Take One docs folder.")
    target = Path(os.getenv("TAKE_ONE_TARGET", directory.parent / "studio" / "target"))
    binary = probe(args.native_encoder or target / ("take-one-studio-avc.exe" if os.name == "nt" else "take-one-studio-avc"))
    handler = partial(StudioHandler, directory=str(directory), native_binary=binary)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as error:
        sys.exit(f"Could not open local port ({error}). Check whether Studio is already running.")
    url = f"http://127.0.0.1:{server.server_port}/studio/"
    if not args.studio:
        url += "?interview=1"
    print(f"Take One Studio  {url}\nNative Blood export: {'available' if binary else 'not built'}\nKeep this terminal open. Press Ctrl+C to stop.", flush=True)
    try:
        if not args.no_browser:
            webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
