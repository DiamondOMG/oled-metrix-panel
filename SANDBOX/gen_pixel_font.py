glyphs = {}
for f in ("ascii.hex", "thai.hex"):
    for line in open(f):
        cp, hx = line.strip().split(":")
        cp = int(cp, 16)
        if cp == 0x20:
            continue
        if len(hx) in (32, 64) and any(c != "0" for c in hx):
            glyphs[cp] = hx

def pack(rows_str):
    assert len(rows_str) == 16
    w = len(rows_str[0])
    assert w in (8, 16)
    hx = []
    for r in rows_str:
        v = 0
        for ch in r:
            v = (v << 1) | (1 if ch == "#" else 0)
        hx.append(f"{v:0{w // 4}X}")
    return "".join(hx)

# ปรับแก้ตัวหางยาว (ป ฝ ฟ ฬ) ให้หางสูงชัดถึงแถว 2 และเกลาหัว/ขา น บ ม พ ผ ช ซ ศ ส ฮ ให้ตรงสวยคม
overrides = {
    # ป: หางขวายาวถึงแถว 2, หัวซ้ายชัด, ขาตรง
    0x0E1B: pack([
        "........",
        "........",
        "......#.",
        "......#.",
        "......#.",
        "......#.",
        ".##...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#####.",
        "........",
        "........",
    ]),
    # ฝ: หางขวายาวถึงแถว 2
    0x0E1D: pack([
        "........",
        "........",
        ".......#",
        ".......#",
        ".......#",
        ".......#",
        ".##....#",
        "..#.#..#",
        "..#.#..#",
        "..#.#..#",
        "..#.#..#",
        "..#.#..#",
        "..#.#..#",
        "..######",
        "........",
        "........",
    ]),
    # ฟ: หางขวายาวถึงแถว 2
    0x0E1F: pack([
        "........",
        "........",
        ".......#",
        ".......#",
        ".......#",
        ".......#",
        ".##....#",
        ".#..#..#",
        ".#..#..#",
        ".#.##..#",
        ".#.#.#.#",
        ".#.#.#.#",
        ".##..#.#",
        ".#....#.",
        "........",
        "........",
    ]),
    # ฬ: หางขวายาวม้วนขึ้นแถว 2
    0x0E2C: pack([
        "........",
        "........",
        ".....##.",
        "....#..#",
        ".....#.#",
        ".......#",
        ".##....#",
        ".#..#..#",
        ".#..#..#",
        ".#.##..#",
        ".#.#.#.#",
        ".#.#.#.#",
        ".##..#.#",
        ".#....#.",
        "........",
        "........",
    ]),
    # บ: หัวซ้ายชัด ขาตรง
    0x0E1A: pack([
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        ".##...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#####.",
        "........",
        "........",
    ]),
    # น: หัวซ้ายชัด ขาตรง หางม้วนล่างขวา
    0x0E19: pack([
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        ".##...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#..##.",
        "..#.#.#.",
        "..###.#.",
        "........",
        "........",
    ]),
    # ม: หัวซ้ายชัด ขาตรง ม้วนล่างซ้าย
    0x0E21: pack([
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        ".##...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        "..#...#.",
        ".##...#.",
        "#.#...#.",
        ".######.",
        "........",
        "........",
    ]),
    # ช: หางขวาตวัดขึ้นแถว 4
    0x0E0A: pack([
        "........",
        "........",
        "........",
        "........",
        ".......#",
        "......#.",
        ".##..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..####..",
        "........",
        "........",
    ]),
    # ซ: หัวหยัก + หางขวาตวัดขึ้นแถว 4
    0x0E0B: pack([
        "........",
        "........",
        "........",
        "........",
        ".......#",
        "......#.",
        ".#.#.#..",
        ".###.#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..#..#..",
        "..####..",
        "........",
        "........",
    ]),
    # ศ: หางขวาตวัดขึ้นแถว 4
    0x0E28: pack([
        "........",
        "........",
        "........",
        "........",
        ".......#",
        "......#.",
        "..#####.",
        ".#....#.",
        ".#.##.#.",
        ".####.#.",
        ".##...#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        "........",
        "........",
    ]),
    # ส: หางขวาตวัดขึ้นแถว 4
    0x0E2A: pack([
        "........",
        "........",
        "........",
        "........",
        ".......#",
        "......#.",
        "..####..",
        ".#....#.",
        "......#.",
        "...##.#.",
        "..#..##.",
        "..#...#.",
        "..##..#.",
        "..##..#.",
        "........",
        "........",
    ]),
    # จ: ตัวโค้งคมไม่งอแปลก
    0x0E08: pack([
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        "......#.",
        "...#..#.",
        "..###.#.",
        "....#.#.",
        "...#..#.",
        "....##..",
        "........",
        "........",
    ]),
}

glyphs.update(overrides)

lines = [
    "// 16px 1-bit bitmap font (ASCII + Thai) based on GNU Unifont 16.0.04 with tuned Thai ascenders.",
    "// Crisp full-pixel glyphs with dedicated vertical zones for Thai vowels and tone marks.",
    "",
    "const glyphs: Record<number, string> = {",
]
for cp in sorted(glyphs):
    lines.append(f'  {cp}: "{glyphs[cp]}",')
lines.append("};")
lines.append("""
const combining = new Set([
  0x0e31, 0x0e34, 0x0e35, 0x0e36, 0x0e37, 0x0e38, 0x0e39, 0x0e3a,
  0x0e47, 0x0e48, 0x0e49, 0x0e4a, 0x0e4b, 0x0e4c, 0x0e4d, 0x0e4e,
]);
const tones = new Set([0x0e48, 0x0e49, 0x0e4a, 0x0e4b, 0x0e4c]);
const upper = new Set([0x0e31, 0x0e34, 0x0e35, 0x0e36, 0x0e37, 0x0e47, 0x0e4d, 0x0e4e]);

type Glyph = { w: number; min_x: number; rows: number[]; full_w: number };
const cache = new Map<number, Glyph>();

function decode_glyph(cp: number): Glyph | undefined {
  const cached = cache.get(cp);
  if (cached) return cached;
  const hex = glyphs[cp];
  if (!hex) return undefined;
  const per = hex.length / 16;
  const full_w = per * 4;
  const rows: number[] = [];
  let min_x = full_w;
  let max_x = -1;
  for (let r = 0; r < 16; r++) {
    const v = parseInt(hex.slice(r * per, (r + 1) * per), 16);
    rows.push(v);
    for (let c = 0; c < full_w; c++) {
      if ((v >> (full_w - 1 - c)) & 1) {
        if (c < min_x) min_x = c;
        if (c > max_x) max_x = c;
      }
    }
  }
  const g = { w: max_x >= min_x ? max_x - min_x + 1 : 0, min_x, rows, full_w };
  cache.set(cp, g);
  return g;
}

export function can_pixel_render(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x20 || cp === 0x0e33 || glyphs[cp]) continue;
    return false;
  }
  return true;
}

/** Render text into a 1-bit pixel grid (16 rows high). Returns width and flat 0/1 mask (row-major). */
export function render_pixel_text(text: string): { width: number; mask: Uint8Array } {
  const chars = [...text];
  let x = 0;
  let last_w = 0;
  for (const ch of chars) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x20) {
      x += 3;
      last_w = 0;
      continue;
    }
    if (cp === 0x0e33) {
      const aa = decode_glyph(0x0e32)!;
      x += aa.w + 1;
      last_w = aa.w;
      continue;
    }
    const g = decode_glyph(cp);
    if (!g || !g.w) continue;
    if (!combining.has(cp)) {
      x += g.w + 1;
      last_w = g.w;
    }
  }
  const width = Math.max(1, x > 0 ? x - 1 : last_w);
  const mask = new Uint8Array(width * 16);

  function stamp(g: Glyph, ox: number, dy: number) {
    for (let r = 0; r < 16; r++) {
      const rr = r + dy;
      if (rr < 0 || rr >= 16) continue;
      const row = g.rows[r];
      if (!row) continue;
      for (let c = 0; c < g.w; c++) {
        if ((row >> (g.full_w - 1 - (g.min_x + c))) & 1) {
          const cc = ox + c;
          if (cc >= 0 && cc < width) mask[rr * width + cc] = 1;
        }
      }
    }
  }

  let cur_x = 0;
  let last_base_x = 0;
  let last_base_w = 0;
  let has_upper = false;

  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0)!;
    if (cp === 0x20) {
      cur_x += 3;
      has_upper = false;
      continue;
    }
    if (cp === 0x0e33) {
      // สระอำ: นิคหิต (0E4D) บนพยัญชนะแถวสระบน (dy=+2 จากแถว 1-2 -> 3-4) + สระอา (0E32)
      const nik = decode_glyph(0x0e4d)!;
      const ox = last_base_x + Math.max(0, last_base_w - nik.w);
      stamp(nik, ox, 2);
      const aa = decode_glyph(0x0e32)!;
      stamp(aa, cur_x, 0);
      last_base_x = cur_x;
      last_base_w = aa.w;
      has_upper = false;
      cur_x += aa.w + 1;
      continue;
    }
    const g = decode_glyph(cp);
    if (!g || !g.w) continue;
    if (combining.has(cp)) {
      // Allow marks to overlap tall ascenders (ป ฝ ฟ ฬ) naturally over the consonant.
      const ox = last_base_x + Math.max(0, last_base_w - g.w);
      const next_cp = i + 1 < chars.length ? chars[i + 1].codePointAt(0)! : 0;
      const followed_by_sara_am = next_cp === 0x0e33;
      const dy = tones.has(cp) && !has_upper && !followed_by_sara_am ? 2 : 0;
      if (upper.has(cp)) has_upper = true;
      stamp(g, ox, dy);
    } else {
      stamp(g, cur_x, 0);
      last_base_x = cur_x;
      last_base_w = g.w;
      has_upper = false;
      cur_x += g.w + 1;
    }
  }
  return { width, mask };
}
""")

with open("../app/pixel_font.ts", "w", encoding="utf-8") as out:
    out.write("\n".join(lines))
print(f"Wrote ../app/pixel_font.ts with {len(glyphs)} glyphs")
