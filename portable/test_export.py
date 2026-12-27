"""Offline end-to-end tests. No third-party Python packages."""
import os
import pathlib
import struct
import subprocess
import tempfile
import unittest
import wave

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXE = pathlib.Path(os.getenv('TAKE_ONE_TARGET', ROOT / 'studio' / 'target')) / 'take-one-render'

def atoms(data):
    offset = 0
    while offset < len(data):
        n, kind = struct.unpack_from('>I4s', data, offset)
        if n < 8 or offset + n > len(data):
            raise ValueError('invalid atom length')
        yield kind, data[offset+8:offset+n]
        offset += n

def sub(data, *levels):
    for key in levels:
        data = dict(atoms(data))[key]
    return data

class TestMovie(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(prefix='Take One ')
        self.addCleanup(d.cleanup)
        self.work = pathlib.Path(d.name)

    def run_export(self, *args, ok=True, timeout=90):
        proc = subprocess.run([EXE, *args], cwd=self.work, env={'PATH':'/nonexistent'}, capture_output=True, timeout=timeout)
        self.assertEqual(proc.returncode == 0, ok, proc.stderr)

    def frames(self, file, count, vertical=False):
        data = (self.work/file).read_bytes()
        self.assertEqual([k for k, _ in atoms(data)], [b'ftyp', b'mdat', b'moov'])
        tracks = [v for k, v in atoms(sub(data,b'moov')) if k==b'trak']
        table = sub(tracks[0], b'mdia', b'minf', b'stbl')
        codec = sub(table, b'stsd')[8:]
        self.assertEqual(codec[4:8], b'jpeg')
        self.assertEqual(struct.unpack_from('>HH',codec,32), (360,640) if vertical else (640,360))
        self.assertEqual(struct.unpack_from('>II',sub(table,b'stts'),8), (count,2000))
        sizes = sub(table,b'stsz')
        self.assertEqual(struct.unpack_from('>II',sizes,4), (0,count))
        pos = struct.unpack_from('>I',sub(table,b'stco'),8)[0]
        frames = []
        for size in struct.unpack('>'+str(count)+'I',sizes[12:]):
            jpg = data[pos:pos+size]
            self.assertEqual(jpg[:2], b'\xff\xd8')
            self.assertEqual(jpg[-2:], b'\xff\xd9')
            frames.append(jpg)
            pos += size
        return frames, tracks, data

    def test_layout_and_motion(self):
        self.run_export('short.mov', '--vertical', '--seconds','1')
        images, tracks, _ = self.frames('short.mov',24, True)
        self.assertEqual(len(tracks),1)
        self.assertGreater(len(set(images)),20)

    def test_audio_and_photo(self):
        self.run_export('scene.mov', '--seconds','1')
        frames, _, _ = self.frames('scene.mov',24)
        (self.work/'one.jpg').write_bytes(frames[0])
        audio = b'\x00\x00\x10\x00' * 24000
        with wave.open(str(self.work/'mic.wav'),'wb') as wav:
            wav.setnchannels(2)
            wav.setframerate(48000)
            wav.setsampwidth(2)
            wav.writeframes(audio)
        self.run_export('with audio.mov','--image','one.jpg','--title','TWO PARTS','--voice','mic.wav','--seconds','1')
        pics, tracks, data = self.frames('with audio.mov',24)
        self.assertNotEqual(pics[0], pics[-1])
        self.assertEqual(len(tracks),2)
        sound = sub(tracks[1], b'mdia', b'minf', b'stbl')
        self.assertIn(b'sowt',sub(sound,b'stsd'))
        offset = struct.unpack_from('>I',sub(sound,b'stco'),8)[0]
        self.assertEqual(data[offset:offset+192000],audio+bytes(96000))

    def test_narration_and_caption_timing_in_both_outputs(self):
        (self.work/'sheet.txt').write_bytes(b'250 500 Watch the *crank* turn\r\n750 1000 Return stroke\r\n')
        mono = b'\x00\x80\x01\x70' * 12000
        with wave.open(str(self.work/'take.wav'), 'wb') as wav:
            wav.setnchannels(1)
            wav.setframerate(48000)
            wav.setsampwidth(2)
            wav.writeframes(mono)
        self.run_export('My cut.mov', '--both', '--seconds', '1', '--captions', 'sheet.txt',
                        '--voice', 'take.wav')
        expected = b'\x00\x80\x00\x80\x01\x70\x01\x70' * 12000 + bytes(96000)
        for vertical in (False, True):
            filename = 'My cut-vertical.mov' if vertical else 'My cut.mov'
            pics, tracks, data = self.frames(filename,24,vertical)
            sound = sub(tracks[1], b'mdia', b'minf', b'stbl')
            start = struct.unpack_from('>I',sub(sound,b'stco'),8)[0]
            self.assertEqual(data[start:start+len(expected)], expected)
            self.run_export('plain.mov','--seconds','1', *(['--vertical'] if vertical else []))
            plain, _, _ = self.frames('plain.mov',24,vertical)
            self.assertEqual([i for i in range(24) if pics[i] != plain[i]],
                             [*range(6,12), *range(18,24)])
            (self.work/'plain.mov').unlink()
        (self.work/'no-emphasis.txt').write_text('250 500 Watch the crank turn\n')
        self.run_export('reference.mov','--seconds','1','--captions','no-emphasis.txt')
        tagged, _, _ = self.frames('My cut.mov',24)
        reference, _, _ = self.frames('reference.mov',24)
        self.assertNotEqual(tagged[6], reference[6])

    def test_pair_preflight_and_caption_errors(self):
        second = self.work/'cut-vertical.mov'
        second.write_bytes(b'keep')
        self.run_export('cut.mov','--seconds','1','--both',ok=False)
        self.assertFalse((self.work/'cut.mov').exists())
        self.assertEqual(second.read_bytes(),b'keep')
        self.run_export('invalid.mov','--seconds','1','--vertical','--both',ok=False)
        for text in ['','0 1 ','0 1001 too late','0 1000 *open','0 1 **','0 900 A\n899 999 B',
                     '-2 20 A','0 250 '+'a'*31,'5 5 blank','1 2 *a* and *b*','0 1000 😀']:
            (self.work/'cues.txt').write_text(text,encoding='utf8')
            self.run_export('bad.mov','--seconds','1','--captions','cues.txt',ok=False)
            self.assertFalse((self.work/'bad.mov').exists())

    @unittest.skipUnless(os.getenv("TAKE_ONE_MINUTE") == "1", "set TAKE_ONE_MINUTE=1 for the full minute")
    def test_full_minute_with_audio_boundaries(self):
        # Exact nonzero samples at either end detect dropped or shifted audio.
        frames = 60 * 48000
        samples = struct.pack('<h',2048) + bytes(2*frames-4) + struct.pack('<h',-2048)
        with wave.open(str(self.work/'clock.wav'), 'wb') as wav:
            wav.setnchannels(1)
            wav.setframerate(48000)
            wav.setsampwidth(2)
            wav.writeframes(samples)
        (self.work/'timing.txt').write_text('0 1500 The *crank* turns\n58000 60000 *One* complete revolution\n')
        self.run_export('minute.mov','--seconds','60','--both','--captions','timing.txt',
                        '--voice','clock.wav',timeout=300)
        expected = struct.pack('<hh',2048,2048) + bytes(4*frames-8) + struct.pack('<hh',-2048,-2048)
        for vertical in (False, True):
            path = 'minute-vertical.mov' if vertical else 'minute.mov'
            pictures, tracks, movie = self.frames(path, 1440, vertical)
            self.assertEqual(len(tracks),2)
            table = sub(tracks[1],b'mdia',b'minf',b'stbl')
            self.assertEqual(struct.unpack_from('>II',sub(table,b'stts'),8), (frames,1))
            offset = struct.unpack_from('>I',sub(table,b'stco'),8)[0]
            self.assertEqual(movie[offset:offset+len(expected)], expected)
            del pictures, tracks, movie

    def test_refuse_invalid_or_existing(self):
        for opts in [('--seconds','0'),('--seconds','61'),('--voice','missing.wav'),('--title','a'*31),('--image','none')]:
            self.run_export('no.mov', *opts, ok=False)
            self.assertFalse((self.work/'no.mov').exists())
        (self.work/'keep.mov').write_bytes(b'keep')
        self.run_export('keep.mov',ok=False)
        self.assertEqual((self.work/'keep.mov').read_bytes(),b'keep')

if __name__=='__main__':
    unittest.main(verbosity=2)
