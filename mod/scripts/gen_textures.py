#!/usr/bin/env python3
"""Generate the mod's original 16x16 textures (no third-party art). Run from mod/: python3 scripts/gen_textures.py"""
import os, struct, zlib, random

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'main', 'resources', 'assets', 'voxelcraft', 'textures')

def png(path, px):
    h, w = len(px), len(px[0])
    raw = b''.join(b'\x00' + b''.join(struct.pack('BBBB', *c) for c in row) for row in px)
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(data)

def grid(c=(0, 0, 0, 0)): return [[c for _ in range(16)] for _ in range(16)]
def shade(c, k): return tuple(max(0, min(255, int(v * k))) for v in c[:3]) + (c[3],)

rnd = random.Random(7)

def casing():
    g = grid()
    base = (150, 152, 158, 255)
    for y in range(16):
        for x in range(16):
            g[y][x] = shade(base, 0.92 + rnd.random() * 0.12)
    for i in range(16):
        for (x, y) in ((i, 0), (i, 15), (0, i), (15, i)): g[y][x] = (70, 72, 80, 255)
        for (x, y) in ((i, 1), (1, i)):
            if 0 < i < 15: g[y][x] = (190, 192, 198, 255)
    for (x, y) in ((2, 2), (13, 2), (2, 13), (13, 13)): g[y][x] = (95, 97, 105, 255)  # rivets
    return g

def builder_side():
    g = casing()
    for x in range(3, 13):  # copper stripe
        g[7][x] = (184, 110, 70, 255); g[8][x] = (150, 85, 55, 255)
    return g

def builder_top():
    g = casing()
    for y in range(4, 12):
        for x in range(4, 12): g[y][x] = (60, 62, 70, 255)
    for y in range(5, 11):
        for x in range(5, 11):
            if (x + y) % 2 == 0: g[y][x] = (120, 80, 160, 255)  # amethyst grid
    return g

def builder_front(active):
    g = casing()
    for y in range(3, 13):
        for x in range(3, 13): g[y][x] = (45, 47, 55, 255)
    lens = (80, 230, 255, 255) if active else (40, 90, 110, 255)
    for y in range(5, 11):
        for x in range(5, 11):
            d = (x - 7.5) ** 2 + (y - 7.5) ** 2
            if d < 9.5: g[y][x] = shade(lens, 1.15 - d / 20)
    if active: g[6][6] = (230, 255, 255, 255)
    for x in range(4, 12): g[12][x] = (200, 40, 40, 255) if not active else (60, 210, 90, 255)
    return g

def paper(fill, line, border):
    g = grid()
    for y in range(2, 14):
        for x in range(2, 15): g[y][x] = shade(fill, 0.96 + rnd.random() * 0.06)
    for x in range(2, 15): g[2][x] = border; g[13][x] = border
    for y in range(2, 14): g[y][2] = border; g[y][14] = border
    for y in (2, 3, 12, 13): g[y][1] = shade(fill, 0.8)  # rolled edge
    return g, line

def blueprint():
    g, line = paper((40, 90, 170, 255), (220, 235, 255, 255), (25, 60, 120, 255))
    for x in range(4, 13): g[11][x] = line          # ground line
    for y in range(6, 11): g[y][5] = line; g[y][11] = line  # walls
    for i in range(4): g[5 - i // 2][5 + i] = line; g[5 - i // 2][11 - i] = line  # roof
    g[3][8] = line
    for y in range(8, 11): g[y][8] = (255, 220, 120, 255)  # door
    return g

def blank_blueprint():
    g, _ = paper((205, 220, 240, 255), None, (70, 110, 170, 255))
    for y in (5, 8, 11):
        for x in range(4, 13, 2): g[y][x] = (150, 175, 210, 255)
    return g

def wand():
    g = grid()
    for i in range(11):  # handle, bottom-left to top-right
        x, y = 2 + i, 13 - i
        g[y][x] = (110, 78, 45, 255); g[y][x + 1 if x < 15 else x] = (80, 56, 32, 255)
    for (x, y) in ((6, 9), (7, 8)): g[y][x] = (200, 160, 60, 255)  # brass band
    tip = [(12, 1), (13, 1), (12, 2), (13, 2), (14, 2), (11, 2), (12, 3), (13, 3), (12, 0)]
    for (x, y) in tip: g[y][x] = (170, 110, 220, 255)
    g[1][12] = (235, 205, 255, 255)
    for (x, y) in ((10, 1), (14, 4), (15, 0)): g[y][x] = (255, 240, 160, 255)  # sparkle
    return g

png(os.path.join(OUT, 'block', 'builder_side.png'), builder_side())
png(os.path.join(OUT, 'block', 'builder_top.png'), builder_top())
png(os.path.join(OUT, 'block', 'builder_front.png'), builder_front(False))
png(os.path.join(OUT, 'block', 'builder_front_active.png'), builder_front(True))
png(os.path.join(OUT, 'item', 'blueprint.png'), blueprint())
png(os.path.join(OUT, 'item', 'blank_blueprint.png'), blank_blueprint())
png(os.path.join(OUT, 'item', 'survey_wand.png'), wand())
print('textures written to', os.path.normpath(OUT))
