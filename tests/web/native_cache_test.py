"""Unit tests for the private, bounded native session cache."""
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from native_cache import NativeGroupCache

class TestNativeCache(unittest.TestCase):
    def test_lru_and_limit(self):
        c = NativeGroupCache(6)
        c.put("a", b"123")
        c.put("b", b"456")
        self.assertEqual(c.get("a"), b"123")  # a most recent
        c.put("c", b"789")
        self.assertIsNone(c.get("b"))
        self.assertEqual(c.resident_bytes, 6)
        c.put("too big", b"1234567")
        self.assertIsNone(c.get("too big"))
        c.put("a", b"1")
        self.assertEqual(c.resident_bytes, 4)

    def test_frame_and_codec_identity(self):
        with tempfile.TemporaryDirectory() as d:
            binary = Path(d) / "encoder"
            binary.write_bytes(b"v1")
            c = NativeGroupCache()
            s = (1920,1080,15,0,"exact")
            key = c.key(binary,s,b"pixels")
            c.put(key,b"avc")
            self.assertEqual(c.get(c.key(binary,s,b"pixels")),b"avc")
            self.assertIsNone(c.get(c.key(binary,s,b"different pixels")))
            self.assertIsNone(c.get(c.key(binary,(*s[:-1],"balanced"),b"pixels")))
            self.assertIsNone(c.get(c.key(binary,(1920,1080,15,1,"exact"),b"pixels")))
            binary.write_bytes(b"v2-longer")
            self.assertIsNone(c.get(c.key(binary,s,b"pixels")))

if __name__=="__main__": unittest.main(verbosity=2)
