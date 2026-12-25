import json

rows = {}
for f in ("ascii.hex", "thai.hex"):
    for line in open(f):
        cp, hx = line.strip().split(":")
        cp = int(cp, 16)
        if len(hx) in (32, 64) and any(c != "0" for c in hx):
            rows[cp] = hx

# Thai combining marks (zero-advance, overlaid on base consonant)
# Upper vowels: 0E31, 0E34-0E37, 0E47, 0E4D, 0E4E
# Lower vowels: 0E38-0E3A
# Tone marks / top: 0E48-0E4C
COMBINING = set([0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E38, 0x0E39, 0x0E3A,
                 0x0E47, 0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E4D, 0x0E4E])
TONES = set([0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C])
UPPER = set([0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E4D, 0x0E4E])
TALL_RIGHT = set([0x0E1B, 0x0E1D, 0x0E1F, 0x0E2C])  # ป ฝ ฟ ฬ

def to_bits(hx):
    per = len(hx) // 16
    w = per * 4
    grid = []
    for r in range(16):
        v = int(hx[r * per:(r + 1) * per], 16)
        grid.append([(v >> (w - 1 - c)) & 1 for c in range(w)])
    return grid

def trim(grid):
    w = len(grid[0])
    min_x, max_x = w, -1
    for r in range(16):
        for c in range(w):
            if grid[r][c]:
                min_x = min(min_x, c)
                max_x = max(max_x, c)
    if max_x < min_x:
        return 0, 0, []
    return min_x, max_x - min_x + 1, grid

def render_word(word):
    canvas = [[0] * 96 for _ in range(16)]
    x = 1
    last_base_x = 1
    last_base_w = 0
    last_base_cp = 0
    has_upper = False
    for ch in word:
        cp = ord(ch)
        if cp == 0x20:
            x += 3
            has_upper = False
            continue
        if cp == 0x0E33:  # สระอำ = นิคหิต (0E4D) บนพยัญชนะ + สระอา (0E32)
            # draw 0E4D above previous base
            g1 = to_bits(rows[0x0E4D])
            m1, w1, _ = trim(g1)
            ox = last_base_x + max(0, last_base_w - w1) - (1 if last_base_cp in TALL_RIGHT else 0)
            for r in range(16):
                for c in range(w1):
                    if g1[r][m1 + c] and 0 <= ox + c < 96:
                        canvas[r][ox + c] = 1
            # then draw 0E32
            cp = 0x0E32
        if cp not in rows:
            continue
        g = to_bits(rows[cp])
        min_x, gw, _ = trim(g)
        if cp in COMBINING:
            # Align right-ish over last base consonant
            ox = last_base_x + max(0, last_base_w - gw)
            if last_base_cp in TALL_RIGHT:
                ox = max(0, ox - 2)
            dy = 0
            if cp in TONES and not has_upper:
                dy = 2  # drop tone mark closer to consonant when no upper vowel
            if cp in UPPER:
                has_upper = True
            for r in range(16):
                for c in range(gw):
                    if g[r][min_x + c]:
                        rr = r + dy
                        cc = ox + c
                        if 0 <= rr < 16 and 0 <= cc < 96:
                            canvas[rr][cc] = 1
        else:
            for r in range(16):
                for c in range(gw):
                    if g[r][min_x + c] and 0 <= x + c < 96:
                        canvas[r][x + c] = 1
            last_base_x = x
            last_base_w = gw
            last_base_cp = cp
            has_upper = False
            x += gw + 1
    return canvas, x

for word in ["กำลังชง", "น้ำผึ้ง", "ได้แล้วจ้า", "ปู๊นๆ 99"]:
    print(f"=== {word} ===")
    c, w = render_word(word)
    for r in range(16):
        print(f"{r:2d} " + "".join("#" if c[r][i] else "." for i in range(min(w + 1, 96))))
