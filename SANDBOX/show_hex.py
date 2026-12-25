import sys
rows = {}
for f in ("thai.hex", "ascii.hex"):
    for line in open(f):
        cp, hx = line.strip().split(":")
        rows[int(cp, 16)] = hx

def bitmap(cp):
    hx = rows[cp]
    w = len(hx) // 4  # 32 hex -> 8 wide, 64 -> 16 wide
    bits = []
    per = len(hx) // 16
    for r in range(16):
        v = int(hx[r * per:(r + 1) * per], 16)
        bits.append([(v >> (per * 4 - 1 - c)) & 1 for c in range(per * 4)])
    return bits

chars = sys.argv[1]
grids = [bitmap(ord(c)) for c in chars]
for r in range(16):
    print("%2d " % r + " ".join("".join("#" if b else "." for b in g[r]) for g in grids))
