"""Run only the local Take One Studio files on a stable loopback origin."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser


def main():
    directory = Path(__file__).resolve().parent.parent / "docs"
    if not (directory / "studio" / "interview.js").exists():
        sys.exit("Keep this launcher with the Take One docs folder.")
    handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 8765), handler)
    except OSError as error:
        sys.exit(f"Could not open port 8765 ({error}). Check whether Studio is already running.")
    url = "http://127.0.0.1:8765/studio/?interview=1"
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
