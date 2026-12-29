"""Process-local, bounded cache for successful native AVC groups.

Only encoded output is stored. Keys bind the verified raw-frame bytes, exact
encoder file identity, dimensions, frame count, mode and alternate IDR ID.
There is no disk storage or sharing between local Studio server processes.
"""
from collections import OrderedDict
from hashlib import sha256
from threading import Lock

CACHE_BYTES = 64 * 1024 * 1024

class NativeGroupCache:
    def __init__(self, limit=CACHE_BYTES):
        self.limit = limit
        self._entries = OrderedDict()
        self._bytes = 0
        self._lock = Lock()

    @staticmethod
    def key_for_digest(binary, settings, digest):
        # A replacement/rebuild of the local executable is a cache miss.
        st = binary.stat()
        identity = (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        if not isinstance(digest, bytes) or len(digest) != 32:
            raise ValueError("Invalid cache digest.")
        return (identity, tuple(settings), digest)

    @classmethod
    def key(cls, binary, settings, raw):
        return cls.key_for_digest(binary, settings, sha256(raw).digest())

    @property
    def modes(self):
        with self._lock:
            return sorted({key[1][-1] for key in self._entries
                           if isinstance(key, tuple) and key[1][-1] in ("exact", "balanced")})

    def get(self, key):
        with self._lock:
            value = self._entries.get(key)
            if value is not None:
                self._entries.move_to_end(key)
            return value

    def put(self, key, value):
        if not isinstance(value, bytes):
            raise TypeError("Cache values must be immutable encoded bytes.")
        if not value or len(value) > self.limit:
            return
        with self._lock:
            old = self._entries.pop(key, None)
            if old is not None:
                self._bytes -= len(old)
            while self._entries and self._bytes + len(value) > self.limit:
                _, evicted = self._entries.popitem(last=False)
                self._bytes -= len(evicted)
            self._entries[key] = value
            self._bytes += len(value)

    @property
    def resident_bytes(self):
        with self._lock:
            return self._bytes
