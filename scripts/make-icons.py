"""Draws the tray icons (a small cup with steam) as PNGs using only the stdlib."""
import struct, sys, zlib, os

def png(path, size, rgb):
    px = [[(0, 0, 0, 0)] * size for _ in range(size)]
    s = size / 16.0
    def fill(x0, y0, x1, y1):
        for y in range(int(y0 * s), int(y1 * s)):
            for x in range(int(x0 * s), int(x1 * s)):
                if 0 <= x < size and 0 <= y < size:
                    px[y][x] = (*rgb, 255)
    fill(2, 7, 12, 8)     # rim
    fill(3, 8, 11, 12)    # body
    fill(4, 12, 10, 13)   # base
    fill(11, 8, 14, 9)    # handle top
    fill(13, 9, 14, 11)   # handle side
    fill(11, 11, 14, 12)  # handle bottom
    fill(1, 14, 13, 15)   # saucer
    for x, (ya, yb) in ((5, (2, 5)), (8, (1, 5))):  # steam
        fill(x, ya, x + 1, yb)
    raw = b''.join(b'\x00' + bytes(c for p in row for c in p) for row in px)
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(data)

out = sys.argv[1]
png(os.path.join(out, 'trayTemplate.png'), 16, (0, 0, 0))
png(os.path.join(out, 'trayTemplate@2x.png'), 32, (0, 0, 0))
png(os.path.join(out, 'tray.png'), 32, (232, 176, 98))
print('icons written to', out)
