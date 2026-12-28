"""Run only the local Take One Studio files on a stable loopback origin."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser
from urllib.parse import urlsplit


class StudioHandler(SimpleHTTPRequestHandler):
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
    directory = Path(__file__).resolve().parent.parent / "docs"
    if not (directory / "studio" / "interview.js").exists():
        sys.exit("Keep this launcher with the Take One docs folder.")
    handler = partial(StudioHandler, directory=str(directory))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 8765), handler)
    except OSError as error:
        sys.exit(f"Could not open port 8765 ({error}). Check whether Studio is already running.")
    url = "http://127.0.0.1:8765/studio/"
    if "--studio" not in sys.argv[1:]:
        url += "?interview=1"
    print(f"Take One Studio  {url}\nKeep this terminal open. Press Ctrl+C to stop.", flush=True)
    try:
        webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
