import type { Frame } from "./gif_codec";

const panel_width = 96;
const panel_height = 16;
const byte_limit = 12 * 1024;

export type SceneCategory = "festival" | "eyes" | "mood" | "general" | "other";

export type BuiltinScene = {
  id: string;
  name: string;
  category: SceneCategory;
  src: string;
  ms: number;
  animated: true;
};

type Width = 48 | 96;
type EncodeGif = (frames: Frame[]) => Uint8Array;

function make_buffer() {
  const buf = new Uint8ClampedArray(panel_width * panel_height * 4);
  for (let i = 3; i < buf.length; i += 4) buf[i] = 255;
  return buf;
}

function set_px(buf: Uint8ClampedArray, x: number, y: number, rgb: number, max_w: Width) {
  if (x < 0 || x >= max_w || y < 0 || y >= panel_height) return;
  const i = (y * panel_width + x) * 4;
  buf[i] = (rgb >> 16) & 255;
  buf[i + 1] = (rgb >> 8) & 255;
  buf[i + 2] = rgb & 255;
  buf[i + 3] = 255;
}

function rect(buf: Uint8ClampedArray, x: number, y: number, w: number, h: number, rgb: number, max_w: Width) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) set_px(buf, x + dx, y + dy, rgb, max_w);
  }
}

function sprite(buf: Uint8ClampedArray, x: number, y: number, rows: string[], palette: Record<string, number>, max_w: Width) {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const color = palette[row[c]];
      if (color !== undefined) set_px(buf, x + c, y + r, color, max_w);
    }
  }
}

function to_base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function build_scene(id: string, name: string, category: SceneCategory, frames: Frame[], encode_gif: EncodeGif): BuiltinScene {
  const bytes = encode_gif(frames);
  if (bytes.length > byte_limit) {
    throw new Error(`Builtin scene ${id} exceeds 12 KiB (${bytes.length} B)`);
  }
  const ms = frames.reduce((sum, f) => sum + f.cs * 10, 0);
  return { id, name, category, animated: true, ms, src: `data:image/gif;base64,${to_base64(bytes)}` };
}

function pair_x(width: Width, eye_w: number): [number, number] {
  const gap = width === 96 ? 20 : 6;
  const start = Math.floor((width - (eye_w * 2 + gap)) / 2);
  return [start, start + eye_w + gap];
}

// === หมวดลูกตา (eyes) ===

// 1. ตากะพริบ & กลอกตา
function scene_eyes_blink(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 14);
  const states = [
    { px: 0, py: 0, open: 10, cs: 90 },
    { px: 2, py: 0, open: 10, cs: 60 },
    { px: -2, py: 0, open: 10, cs: 60 },
    { px: 0, py: 0, open: 10, cs: 50 },
    { px: 0, py: 0, open: 4, cs: 10 },
    { px: 0, py: 0, open: 1, cs: 12 },
    { px: 0, py: 0, open: 4, cs: 10 },
  ];
  const frames: Frame[] = states.map(({ px, py, open, cs }) => {
    const buf = make_buffer();
    const top = Math.floor((16 - open) / 2);
    for (const ex of [lx, rx]) {
      if (open <= 1) {
        rect(buf, ex + 1, 8, 12, 1, 0xffffff, width);
      } else {
        rect(buf, ex + 2, top, 10, open, 0xffffff, width);
        rect(buf, ex + 1, top + 1, 12, Math.max(1, open - 2), 0xffffff, width);
        if (open >= 8) {
          rect(buf, ex + 5 + px, 6 + py, 4, 4, 0x101828, width);
          set_px(buf, ex + 5 + px, 6 + py, 0x70e8ff, width);
        }
      }
    }
    return { pixels: buf, cs };
  });
  return build_scene("eyes-blink", "ตากะพริบ", "eyes", frames, encode_gif);
}

// 2. ตาไซเบอร์ (สีฟ้าเรืองแสงสไตล์หุ่นยนต์/หน้ารถ)
function scene_eyes_cyber(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const ew = width === 96 ? 18 : 14;
  const [lx, rx] = pair_x(width, ew);
  const states = [
    { shift: 0, h: 10, cs: 80 },
    { shift: 3, h: 10, cs: 50 },
    { shift: -3, h: 10, cs: 50 },
    { shift: 0, h: 10, cs: 40 },
    { shift: 0, h: 4, cs: 8 },
    { shift: 0, h: 2, cs: 10 },
    { shift: 0, h: 4, cs: 8 },
  ];
  const frames: Frame[] = states.map(({ shift, h, cs }) => {
    const buf = make_buffer();
    const top = Math.floor((16 - h) / 2);
    for (const ex of [lx, rx]) {
      const x = ex + shift;
      rect(buf, x + 2, top, ew - 4, h, 0x00d4ff, width);
      if (h > 2) {
        rect(buf, x + 1, top + 1, ew - 2, h - 2, 0x00d4ff, width);
        rect(buf, x + 3, top + 1, ew - 6, Math.max(1, h - 2), 0x80f2ff, width);
      }
      if (h >= 8) {
        rect(buf, x + 4, top + 2, 3, 2, 0xffffff, width);
      }
    }
    return { pixels: buf, cs };
  });
  return build_scene("eyes-cyber", "ตาไซเบอร์", "eyes", frames, encode_gif);
}

// 3. ตาแมว (เหลืองทองม่านตาขีดตั้ง หรี่ตา-เบิกกว้าง)
function scene_eyes_cat(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 14);
  const states = [
    { slit: 2, h: 10, cs: 70 },
    { slit: 4, h: 10, cs: 50 },
    { slit: 2, h: 10, cs: 60 },
    { slit: 2, h: 4, cs: 12 },
    { slit: 2, h: 1, cs: 14 },
    { slit: 2, h: 4, cs: 12 },
  ];
  const frames: Frame[] = states.map(({ slit, h, cs }) => {
    const buf = make_buffer();
    const top = Math.floor((16 - h) / 2);
    for (const ex of [lx, rx]) {
      if (h <= 1) {
        rect(buf, ex + 1, 8, 12, 1, 0xffd228, width);
      } else {
        rect(buf, ex + 3, top, 8, h, 0xffd228, width);
        rect(buf, ex + 1, top + 1, 12, Math.max(1, h - 2), 0xffb814, width);
        if (h >= 8) {
          const sx = ex + Math.floor((14 - slit) / 2);
          rect(buf, sx, top + 1, slit, h - 2, 0x0c0c10, width);
          set_px(buf, sx, top + 2, 0xffffff, width);
        }
      }
    }
    return { pixels: buf, cs };
  });
  return build_scene("eyes-cat", "ตาแมว", "eyes", frames, encode_gif);
}

// 4. ขยิบตา (ตาฟ้าใส ขยิบข้างขวา + ประกายวิ้ง)
function scene_eyes_wink(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 14);
  const wink_rows = [
    "..cccc......",
    "......ccc...",
    ".........cc.",
    "......ccc...",
    "..cccc......",
  ];
  const frames: Frame[] = [false, false, true, true, false].map((winking, i) => {
    const buf = make_buffer();
    // ตาซ้ายเปิดตลอด
    rect(buf, lx + 2, 3, 10, 10, 0x38d0ff, width);
    rect(buf, lx + 1, 4, 12, 8, 0x38d0ff, width);
    rect(buf, lx + 4, 5, 4, 4, 0xffffff, width);
    // ตาขวาขยิบ
    if (winking) {
      sprite(buf, rx + 1, 6, wink_rows, { c: 0x38d0ff }, width);
      // ประกายวิ้ง
      const sy = i % 2 === 0 ? 2 : 3;
      set_px(buf, rx + 13, sy, 0xffe850, width);
      set_px(buf, rx + 12, sy + 1, 0xffe850, width);
      set_px(buf, rx + 14, sy + 1, 0xffe850, width);
      set_px(buf, rx + 13, sy + 2, 0xffe850, width);
    } else {
      rect(buf, rx + 2, 3, 10, 10, 0x38d0ff, width);
      rect(buf, rx + 1, 4, 12, 8, 0x38d0ff, width);
      rect(buf, rx + 4, 5, 4, 4, 0xffffff, width);
    }
    return { pixels: buf, cs: winking ? 35 : 45 };
  });
  return build_scene("eyes-wink", "ขยิบตา", "eyes", frames, encode_gif);
}

// === หมวดอารมณ์ (mood) ===

// 5. ยิ้มมีความสุข (^ ^ + แก้มแดง)
function scene_mood_happy(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 12);
  const arc = [
    "....yyyy....",
    "..yy....yy..",
    ".y........y.",
    "y..........y",
  ];
  const frames: Frame[] = [0, 1, 0, -1].map(bob => {
    const buf = make_buffer();
    const y = 4 + (bob > 0 ? 1 : 0);
    sprite(buf, lx, y, arc, { y: 0xffe048 }, width);
    sprite(buf, rx, y, arc, { y: 0xffe048 }, width);
    // แก้มแดง
    rect(buf, lx - 2, 11, 4, 2, 0xff5a7e, width);
    rect(buf, rx + 10, 11, 4, 2, 0xff5a7e, width);
    // ปากยิ้มตรงกลาง
    const mid = Math.floor(width / 2);
    rect(buf, mid - 3, 11, 6, 1, 0xffe048, width);
    set_px(buf, mid - 4, 10, 0xffe048, width);
    set_px(buf, mid + 3, 10, 0xffe048, width);
    return { pixels: buf, cs: 30 };
  });
  return build_scene("mood-happy", "ยิ้มมีความสุข", "mood", frames, encode_gif);
}

// 6. หลงรัก (ตาหัวใจเต้นตุบๆ)
function scene_mood_love(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 11);
  const big = [
    ".rrr...rrr.",
    "rrrrr.rrrrr",
    "rwwrrrrrrrr",
    "rrrrrrrrrrr",
    ".rrrrrrrrr.",
    "..rrrrrrr..",
    "...rrrrr...",
    "....rrr....",
    ".....r.....",
  ];
  const small = [
    "...........",
    "..rr...rr..",
    ".rwrr.rrrr.",
    ".rrrrrrrrr.",
    "..rrrrrrr..",
    "...rrrrr...",
    "....rrr....",
    ".....r.....",
    "...........",
  ];
  const pal = { r: 0xff2a5a, w: 0xffb8cc };
  const frames: Frame[] = [big, small, big, small].map((art, i) => {
    const buf = make_buffer();
    sprite(buf, lx, 3, art, pal, width);
    sprite(buf, rx, 3, art, pal, width);
    if (i % 2 === 0) {
      rect(buf, lx - 2, 13, 3, 1, 0xff7096, width);
      rect(buf, rx + 10, 13, 3, 1, 0xff7096, width);
    }
    return { pixels: buf, cs: 26 };
  });
  return build_scene("mood-love", "หลงรัก", "mood", frames, encode_gif);
}

// 7. โกรธ (คิ้วขมวดตาแดง + เส้นโมโห)
function scene_mood_angry(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 13);
  const eye_l = [
    "rr...........",
    ".rrr.........",
    "..rrrr.......",
    "...rrrrrr....",
    "..rrrrrrrrr..",
    "..rrrrrrrrr..",
    "...rrrrrrr...",
    "....rrrrr....",
  ];
  const eye_r = [
    "...........rr",
    ".........rrr.",
    ".......rrrr..",
    "....rrrrrr...",
    "..rrrrrrrrr..",
    "..rrrrrrrrr..",
    "...rrrrrrr...",
    "....rrrrr....",
  ];
  const frames: Frame[] = [0, 1, 0, 1].map(pulse => {
    const buf = make_buffer();
    const col = pulse ? 0xff2222 : 0xff5a1f;
    sprite(buf, lx, 4, eye_l, { r: col }, width);
    sprite(buf, rx, 4, eye_r, { r: col }, width);
    // เครื่องหมายโมโหกะพริบ
    if (pulse) {
      const vx = Math.min(width - 5, rx + 14);
      set_px(buf, vx, 2, 0xff3b30, width);
      set_px(buf, vx + 1, 3, 0xff3b30, width);
      set_px(buf, vx + 3, 2, 0xff3b30, width);
      set_px(buf, vx + 2, 3, 0xff3b30, width);
      set_px(buf, vx + 1, 5, 0xff3b30, width);
      set_px(buf, vx + 2, 5, 0xff3b30, width);
    }
    return { pixels: buf, cs: 22 };
  });
  return build_scene("mood-angry", "โกรธ", "mood", frames, encode_gif);
}

// 8. ง่วงนอน (ตาหลับ + Z z z ลอยขึ้น)
function scene_mood_sleepy(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const [lx, rx] = pair_x(width, 12);
  const z_art = [
    "zzzz",
    "..z.",
    ".z..",
    "zzzz",
  ];
  const frames: Frame[] = [0, 1, 2, 3, 4, 5].map(f => {
    const buf = make_buffer();
    // ตาหลับโค้งลง
    for (const ex of [lx, rx]) {
      rect(buf, ex + 2, 9, 8, 2, 0x8aa8ff, width);
      set_px(buf, ex + 1, 8, 0x8aa8ff, width);
      set_px(buf, ex + 10, 8, 0x8aa8ff, width);
    }
    // ตัว Z ลอยขึ้น
    const zx = Math.min(width - 5, rx + 12);
    const zy = 9 - f;
    sprite(buf, zx, zy, z_art, { z: 0xd0e0ff }, width);
    return { pixels: buf, cs: 28 };
  });
  return build_scene("mood-sleepy", "ง่วงนอน", "mood", frames, encode_gif);
}

// 9. เท่ใส่แว่น (แว่นกันแดดมีแสงสะท้อนวิ่งผ่าน)
function scene_mood_cool(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const glass = [
    "gggggggggggggggggggggggggggggg",
    "gbbbbbbbbbbbbggggbbbbbbbbbbbbg",
    "gbbbbbbbbbbbbg..gbbbbbbbbbbbbg",
    "gbbbbbbbbbbbbg..gbbbbbbbbbbbbg",
    ".gbbbbbbbbbbg....gbbbbbbbbbbg.",
    "..gbbbbbbbbg......gbbbbbbbbg..",
    "...gggggggg........gggggggg...",
  ];
  const gx = Math.floor((width - 30) / 2);
  const frames: Frame[] = [];
  for (let f = 0; f < 10; f++) {
    const buf = make_buffer();
    sprite(buf, gx, 4, glass, { g: 0xe2e8f0, b: 0x162448 }, width);
    // แสงสะท้อนเฉียงวิ่งผ่านแว่น
    const sx = gx + f * 3;
    for (let y = 0; y < 5; y++) {
      const px = sx - y;
      if (px > gx && px < gx + 29 && Math.abs(px - (gx + 14.5)) > 1.5) {
        set_px(buf, px, 5 + y, 0xffffff, width);
        set_px(buf, px + 1, 5 + y, 0x7dd3fc, width);
      }
    }
    frames.push({ pixels: buf, cs: 16 });
  }
  return build_scene("mood-cool", "เท่ใส่แว่น", "mood", frames, encode_gif);
}

export function builtin_expressions(width: Width, encode_gif: EncodeGif): BuiltinScene[] {
  return [
    scene_eyes_blink(width, encode_gif),
    scene_eyes_cyber(width, encode_gif),
    scene_eyes_cat(width, encode_gif),
    scene_eyes_wink(width, encode_gif),
    scene_mood_happy(width, encode_gif),
    scene_mood_love(width, encode_gif),
    scene_mood_angry(width, encode_gif),
    scene_mood_sleepy(width, encode_gif),
    scene_mood_cool(width, encode_gif),
  ];
}
