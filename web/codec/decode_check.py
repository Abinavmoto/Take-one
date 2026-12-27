"""Optional independent decoder QA. No part of this file ships in the studio."""

from pathlib import Path
import subprocess
import numpy as np


def verify(name, width, height):
    fixture = Path(__file__).resolve().parent / 'target' / name
    decoded = subprocess.check_output([
        'ffmpeg', '-nostdin', '-loglevel', 'error', '-xerror', '-threads', '2',
        '-i', str(fixture.with_suffix('.h264')), '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'
    ])
    src = np.memmap(fixture.with_suffix('.rgba'), dtype=np.uint8, mode='r',
                    shape=(8, height, width, 4))
    actual = np.frombuffer(decoded, dtype=np.uint8).reshape((len(src), width*height*3//2))
    for i, frame in enumerate(src):
        # Reference conversion in scalar channels. Chroma samples each average
        # the corresponding 2x2 square before rounding to 8 bits.
        red, green, blue = frame[:, :, :3].astype(np.int32).transpose(2, 0, 1)
        y = (red*2991 + green*10064 + blue*1016 + 270336) >> 14
        r, g, b = [channel.reshape(height//2, 2, width//2, 2).sum(axis=(1, 3))
                   for channel in (red, green, blue)]
        cb = (8421376 + b*7196 - r*1649 - g*5547) >> 16
        cr = (8421376 + r*7196 - g*6536 - b*660) >> 16
        expected = np.concatenate([v.reshape(-1) for v in (y, cb, cr)])
        np.testing.assert_array_equal(actual[i], expected, err_msg=f'{name} frame {i}')
    print(f'{name} decoded {len(src)} frames, all YUV samples match')


if __name__ == '__main__':
    for case in [('tiny', 2, 2), ('edge', 146, 98),
                 ('tall', 1080, 1920), ('wide', 1920, 1080)]:
        verify(*case)
