"""Opt-in loopback-only binding to the compiled Blood Studio AVC encoder.

The browser owns all media decoding, compositing, project data and final MP4
assembly. Only rendered RGBA frames and the sample-size table cross this
local boundary. No supplied command, path or remote URL is ever executed.
"""
import json
import os
from pathlib import Path
import select
import socket
import zlib
import subprocess
from threading import BoundedSemaphore, Event, Thread
from native_cache import NativeGroupCache

PROTOCOL = "take-one-studio-avc/2"
CAPABILITY = "/__takeone/native"
ENCODE = CAPABILITY + "/avc"
CONFIG = CAPABILITY + "/config"
LOOKUP = CAPABILITY + "/lookup"
LIMIT = 128 * 1024 * 1024
MAX_FRAMES = 1800
SIZES = {(640, 360), (360, 640), (1280, 720), (720, 1280), (1920, 1080), (1080, 1920)}
SLOTS = BoundedSemaphore(2)
GROUP_CACHE = NativeGroupCache()


def probe(path):
    """Resolve only the local executable configured at launcher startup."""
    if path is None:
        return None
    try:
        binary = Path(path).resolve(strict=True)
        if not binary.is_file() or not os.access(binary, os.X_OK):
            return None
        test = subprocess.run([str(binary), "--version"], capture_output=True,
                              text=True, timeout=5, check=True)
        if test.stderr.strip() != PROTOCOL:
            return None
        return binary
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


class NativeExportMixin:
    native_binary = None

    def native_host(self):
        return f"127.0.0.1:{self.server.server_port}"

    def native_reply(self, code, value):
        body = json.dumps(value).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def native_error(self, code, message):
        # Never try to parse a second request after refusing an unread body.
        self.close_connection = True
        try:
            self.native_reply(code, {"error": message})
        except (OSError, ConnectionError):
            pass

    def native_authorized(self):
        return (self.client_address[0] == "127.0.0.1" and
                self.headers.get_all("Host") == [self.native_host()])

    def native_get(self):
        if not self.native_authorized():
            return self.native_error(403, "Native export is local only.")
        self.native_reply(200, {"protocol": PROTOCOL,
                                "available": bool(self.native_binary),
                                "maxFrames": MAX_FRAMES, "maxGroupBytes": LIMIT,
                                "cacheModes": GROUP_CACHE.modes})

    def native_integer(self, key):
        values = self.headers.get_all(key)
        if not values or len(values) != 1 or not values[0].isascii() or not values[0].isdigit() or len(values[0]) > 10:
            raise ValueError("Invalid integer in native export.")
        return int(values[0])

    def native_post(self, path):
        # Deny cross-origin requests and DNS rebinding even on the local
        # listener. No CORS headers or OPTIONS permission are provided.
        if (not self.native_authorized() or
                self.headers.get_all("Origin") != ["http://" + self.native_host()] or
                self.headers.get_all("X-TakeOne-Native") != [PROTOCOL]):
            return self.native_error(403, "Native export requires the local Studio origin.")
        if not self.native_binary:
            return self.native_error(503, "Native Blood encoder is not built.")
        if self.headers.get_all("Transfer-Encoding") or self.headers.get_all("Content-Type") != ["application/octet-stream"]:
            return self.native_error(400, "Native export expects a bounded binary body.")
        try:
            length = self.native_integer("Content-Length")
            w = self.native_integer("X-TakeOne-Width")
            h = self.native_integer("X-TakeOne-Height")
            if (w, h) not in SIZES:
                raise ValueError("Unsupported native export resolution.")
            count = self.native_integer("X-TakeOne-Frames")
            if path in (ENCODE, LOOKUP):
                alternate = self.native_integer("X-TakeOne-Alternate")
                modes = self.headers.get_all("X-TakeOne-Mode")
                if modes not in (["exact"], ["balanced"]) or alternate not in (0, 1) or not 1 <= count <= 30:
                    raise ValueError("Invalid native frame group.")
                expected = w * h * 4 * count
                transport = self.headers.get_all("X-TakeOne-Transport") or ["raw"]
                if transport not in (["raw"], ["gzip"]) or expected > LIMIT:
                    raise ValueError("Invalid native transport or oversized frame group.")
                if path == LOOKUP:
                    if transport != ["raw"] or length != 32:
                        raise ValueError("Invalid native cache digest.")
                    expected = 32
                elif transport == ["raw"] and length != expected or transport == ["gzip"] and not 0 < length <= expected:
                    raise ValueError("Incomplete or oversized native frame group.")
                zipped = transport == ["gzip"]
                args = ["encode", str(w), str(h), str(count), str(alternate), modes[0]]
                output_limit = LIMIT
            else:
                if not 1 <= count <= MAX_FRAMES or length != count * 4 or self.headers.get_all("X-TakeOne-Transport") not in (None, ["raw"]):
                    raise ValueError("Incomplete native sample-size table.")
                expected = length
                zipped = False
                args = ["config", str(w), str(h)]
                output_limit = 128
        except ValueError as error:
            return self.native_error(400, str(error))
        if not SLOTS.acquire(blocking=False):
            return self.native_error(503, "Native export is busy. Try again in a moment.")
        started = False
        try:
            # There are no on-disk copies of rendered frames; one bounded
            # input and result are held per request, at most two requests.
            self.connection.settimeout(60)
            body = bytearray()
            remaining = length
            decoder = zlib.decompressobj(16 + zlib.MAX_WBITS) if zipped else None
            while remaining:
                block = self.rfile.read(min(remaining, 1024 * 1024))
                if not block:
                    raise ValueError("Native export was interrupted.")
                remaining -= len(block)
                if decoder:
                    # Bound inflation to the exact RGBA frame count. Reject
                    # concatenated/trailing streams and incomplete checksums.
                    body.extend(decoder.decompress(block, expected - len(body) + 1))
                    if decoder.unconsumed_tail or decoder.unused_data or len(body) > expected:
                        raise ValueError("Invalid compressed frame group.")
                else:
                    body.extend(block)
            if len(body) != expected or decoder and not decoder.eof:
                raise ValueError("Incomplete native frame group.")
            if path == LOOKUP:
                key = GROUP_CACHE.key_for_digest(self.native_binary, (PROTOCOL, *args), bytes(body))
            elif path == ENCODE:
                key = GROUP_CACHE.key(self.native_binary, (PROTOCOL, *args), body)
            else:
                key = None
            cached = GROUP_CACHE.get(key) if key is not None else None
            hit = cached is not None
            if path == LOOKUP and not hit:
                return self.native_error(404, "Native cache miss.")
            if hit:
                result = cached
            else:
                command = [str(self.native_binary), *args]
                with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL) as process:
                    stop = Event()

                    def watch_cancel():
                        while not stop.wait(.05):
                            try:
                                readable, _, _ = select.select([self.connection], [], [], 0)
                                if readable and not self.connection.recv(1, socket.MSG_PEEK):
                                    process.kill()
                                    return
                            except (OSError, ValueError):
                                # On disconnect or closed socket the result is no
                                # longer useful. A process may already have exited.
                                try:
                                    process.kill()
                                except OSError:
                                    pass
                                return

                    watcher = Thread(target=watch_cancel, daemon=True)
                    watcher.start()
                    try:
                        result, _ = process.communicate(input=body, timeout=90)
                    except BaseException:
                        process.kill()
                        process.communicate()
                        raise
                    finally:
                        stop.set()
                        watcher.join(timeout=.2)
                    if process.returncode:
                        return self.native_error(422, "Native Blood rejected this group. Choose a browser encoder to retry.")
            del body
            size = len(result)
            if not 0 < size <= output_limit:
                return self.native_error(422, "Native encoder returned an invalid response size.")
            if key is not None and not hit:
                GROUP_CACHE.put(key, result)
            self.send_response(200)
            if key is not None:
                self.send_header("X-TakeOne-Cache", "hit" if hit else "miss")
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            started = True
            self.wfile.write(result)
        except (OSError, ConnectionError, ValueError, subprocess.SubprocessError, zlib.error):
            if not started:
                self.native_error(422, "Native export was interrupted or timed out. Retry with a browser encoder.")
        finally:
            SLOTS.release()
