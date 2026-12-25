import type { Frame } from "./gif_codec";

const panel_width = 96;
const panel_height = 16;
const byte_limit = 12 * 1024;

export type BuiltinScene = {
  id: string;
  name: string;
  src: string;
  ms: number;
  animated: true;
};

type Width = 48 | 96;
type EncodeGif = (frames: Frame[]) => Uint8Array;
type RenderText = (text: string) => { width: number; mask: Uint8Array };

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

function build_scene(id: string, name: string, frames: Frame[], encode_gif: EncodeGif): BuiltinScene {
  const bytes = encode_gif(frames);
  if (bytes.length > byte_limit) {
    throw new Error(`Builtin scene ${id} exceeds 12 KiB (${bytes.length} B)`);
  }
  const ms = frames.reduce((sum, f) => sum + f.cs * 10, 0);
  return {
    id,
    name,
    animated: true,
    ms,
    src: `data:image/gif;base64,${to_base64(bytes)}`,
  };
}

// 1. ต้นคริสต์มาส (ไฟกะพริบ + ดาวทอง + ของขวัญ + หิมะโปรย)
function scene_xmas_tree(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const tree_rows = [
    ".....*.....",
    "....***....",
    ".....g.....",
    "....g1g....",
    "...ggggg...",
    "..gg2gggg..",
    "...gg3gg...",
    "..gg1gggg..",
    ".ggggg2ggg.",
    "..gg3gggg..",
    ".gggg1gggg.",
    "ggg2gggg3gg",
    "....bbb....",
    "....bbb....",
  ];
  const snow_seeds = width === 96
    ? [3, 11, 19, 28, 37, 45, 54, 63, 72, 81, 89, 94]
    : [3, 10, 18, 29, 38, 45];
  const trees = width === 96 ? [14, 42, 70] : [18];
  const frames: Frame[] = [];

  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    // พื้นหิมะบางๆ แถวล่าง
    rect(buf, 0, 15, width, 1, 0xd8f0ff, width);
    // หิมะตก
    for (let i = 0; i < snow_seeds.length; i++) {
      const sx = (snow_seeds[i] + ((f + i) % 2)) % width;
      const sy = (f * 2 + i * 3) % 15;
      set_px(buf, sx, sy, 0xffffff, width);
    }
    // ต้นคริสต์มาส + ไฟสลับสี
    const c1 = f % 2 === 0 ? 0xff2a2a : 0xffe040;
    const c2 = f % 2 === 0 ? 0x40d8ff : 0xff40b0;
    const c3 = f % 2 === 0 ? 0xffe040 : 0xff2a2a;
    const star = f % 2 === 0 ? 0xffea4a : 0xffffff;
    const pal: Record<string, number> = {
      "*": star,
      g: 0x16a83a,
      b: 0x8a4b1f,
      "1": c1,
      "2": c2,
      "3": c3,
    };
    for (const tx of trees) {
      sprite(buf, tx, 1, tree_rows, pal, width);
      // กล่องของขวัญเล็กข้างต้น
      rect(buf, tx - 3, 12, 3, 3, 0xff2a2a, width);
      rect(buf, tx - 2, 12, 1, 3, 0xffea4a, width);
      rect(buf, tx + 11, 13, 3, 2, 0x3088ff, width);
      rect(buf, tx + 12, 13, 1, 2, 0xffffff, width);
    }
    frames.push({ pixels: buf, cs: 22 });
  }
  return build_scene("xmas-tree", "ต้นคริสต์มาส", frames, encode_gif);
}

// 2. ซานต้า & กวางเรนเดียร์ (เลื่อนซานต้า + เรนเดียร์จมูกแดงวิ่ง + หิมะโปรย)
function scene_santa_reindeer(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const sled_rows = [
    "....rr.....",
    "...rrrw....",
    "...pppp....",
    "...wwww....",
    "..rrrrrr...",
    ".grrrrrrg..",
    "ggggggggg..",
    "..g....g...",
    "gggggggggg.",
  ];
  const deer_a = [
    "......y.y.",
    ".......y..",
    "......nnn.",
    ".....nnnnR",
    ".nnnnnn...",
    "nnnnnnn...",
    ".n....n...",
    "n......n..",
  ];
  const deer_b = [
    "......y.y.",
    ".......y..",
    "......nnn.",
    ".....nnnnR",
    ".nnnnnn...",
    "nnnnnnn...",
    "..n..n....",
    "..n..n....",
  ];
  const pal: Record<string, number> = {
    r: 0xff2424,
    w: 0xffffff,
    p: 0xffc89a,
    g: 0xffc428,
    n: 0xb86b2a,
    y: 0xe6c070,
    R: 0xff1818,
  };
  const step_px = width === 96 ? 4 : 3;
  const total_w = 28;
  const steps = Math.ceil((width + total_w) / step_px);
  const frames: Frame[] = [];

  for (let f = 0; f < steps; f++) {
    const buf = make_buffer();
    // ดาวและหิมะ
    for (let i = 0; i < (width === 96 ? 12 : 6); i++) {
      const sx = (i * 11 + f * 2) % width;
      const sy = (i * 5 + f) % 15;
      set_px(buf, sx, sy, i % 3 === 0 ? 0xffe880 : 0xd8f0ff, width);
    }
    rect(buf, 0, 15, width, 1, 0xe8f6ff, width);
    const x = -total_w + f * step_px;
    const bob = f % 2;
    // เลื่อนซานต้า
    sprite(buf, x, 5 + bob, sled_rows, pal, width);
    // เชือกเชื่อม
    rect(buf, x + 10, 10 + bob, 6, 1, 0xffd050, width);
    // กวางเรนเดียร์
    const deer = f % 2 === 0 ? deer_a : deer_b;
    const deer_pal = { ...pal, R: f % 2 === 0 ? 0xff1818 : 0xff7070 };
    sprite(buf, x + 16, 6 - bob, deer, deer_pal, width);
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("santa-reindeer", "ซานต้า & เรนเดียร์", frames, encode_gif);
}

// 3. ตุ๊กตาหิมะ (โบกมือ + หมวก + ผ้าพันคอ + หิมะตก)
function scene_snowman(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const snow_a = [
    "...kkkk...",
    "...kkkk...",
    "..rrrrrr..",
    "...wwww...",
    "..wbwbww..",
    "..wwwoww..",
    "..rrrrrr..",
    "b.wwwwww.b",
    ".bwwkwwwb.",
    "..wwwwww..",
    ".wwwkwwww.",
    ".wwwwwwww.",
    "..wwwwww..",
  ];
  const snow_b = [
    "...kkkk...",
    "...kkkk...",
    "..rrrrrr..",
    "...wwww...",
    "..wbwbww..",
    "..wwwoww..",
    "b.rrrrrr.b",
    ".bwwwwwwb.",
    "..wwkwww..",
    "..wwwwww..",
    ".wwwkwwww.",
    ".wwwwwwww.",
    "..wwwwww..",
  ];
  const pal: Record<string, number> = {
    k: 0x303848,
    r: 0xff2828,
    w: 0xf4faff,
    b: 0x182030,
    o: 0xff8018,
  };
  const centers = width === 96 ? [16, 44, 72] : [19];
  const frames: Frame[] = [];

  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    rect(buf, 0, 15, width, 1, 0xd8f0ff, width);
    for (let i = 0; i < (width === 96 ? 14 : 7); i++) {
      const sx = (i * 7 + (f % 2)) % width;
      const sy = (i * 3 + f * 2) % 15;
      set_px(buf, sx, sy, 0xffffff, width);
    }
    const art = f % 2 === 0 ? snow_a : snow_b;
    for (const cx of centers) {
      sprite(buf, cx, 2, art, pal, width);
    }
    frames.push({ pixels: buf, cs: 26 });
  }
  return build_scene("snowman", "ตุ๊กตาหิมะ", frames, encode_gif);
}

// 4. Merry Christmas (ข้อความคริสต์มาสสลับสีแดง-เขียว-ทอง + หิมะโปรย + ดาวกะพริบ)
function scene_merry_xmas(width: Width, encode_gif: EncodeGif, render_pixel_text: RenderText): BuiltinScene {
  const text = "MERRY CHRISTMAS";
  const rendered = render_pixel_text(text);
  const mini_tree = [
    "..*..",
    "..g..",
    ".ggg.",
    "ggggg",
    "..b..",
  ];
  const scroll_len = rendered.width + 18;
  const step_px = width === 96 ? 6 : 5;
  const total_steps = Math.ceil((width + scroll_len) / step_px);
  const frames: Frame[] = [];

  for (let f = 0; f < total_steps; f++) {
    const buf = make_buffer();
    // หิมะและดาวกะพริบด้านหลัง
    for (let i = 0; i < (width === 96 ? 10 : 5); i++) {
      const sx = (i * 13 + f * 2) % width;
      const sy = (i * 5 + f) % 16;
      set_px(buf, sx, sy, i % 2 === 0 ? 0xffe870 : 0xb8e4ff, width);
    }
    const start_x = width - f * step_px;
    // ต้นคริสต์มาสจิ๋วนำหน้า
    const tpal = { "*": f % 2 === 0 ? 0xffea4a : 0xffffff, g: 0x1ac84a, b: 0x8a4b1f };
    sprite(buf, start_x, 8, mini_tree, tpal, width);
    // ตัวอักษรสลับสีแดง / เขียว / ทอง
    const colors = [0xff2e38, 0x26e65a, 0xffd94a, 0xffffff];
    for (let y = 0; y < panel_height; y++) {
      for (let x = 0; x < rendered.width; x++) {
        if (rendered.mask[y * rendered.width + x]) {
          const band = Math.floor(x / 6);
          const color = colors[(band + Math.floor(f / 2)) % colors.length];
          set_px(buf, start_x + 8 + x, y, color, width);
        }
      }
    }
    // ต้นคริสต์มาสจิ๋วปิดท้าย
    sprite(buf, start_x + 11 + rendered.width, 8, mini_tree, tpal, width);
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("merry-xmas", "Merry Christmas", frames, encode_gif);
}

// 5. คลื่นทะเลน้ำกระเซ็น (คลื่นหลายชั้น + ฟองคลื่นขาว + หยดน้ำกระเซ็น)
function scene_ocean_waves(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const frames: Frame[] = [];
  const total_frames = 12;
  const splash_x = width === 96 ? [14, 38, 62, 84] : [10, 26, 40];

  for (let f = 0; f < total_frames; f++) {
    const buf = make_buffer();
    const phase = (f / total_frames) * Math.PI * 2;

    // ท้องฟ้ายามค่ำ/แสงสะท้อนอ่อนๆ ด้านบนเล็กน้อย
    for (let x = 0; x < width; x++) {
      // คลื่นหลัง (ฟ้าเข้ม)
      const h_back = 7 + Math.round(Math.sin(x * 0.16 - phase) * 1.6);
      // คลื่นกลาง (ฟ้าใส)
      const h_mid = 10 + Math.round(Math.sin(x * 0.22 + phase * 1.0 + 1.2) * 1.7);
      // คลื่นหน้า (น้ำเงินเข้ม)
      const h_front = 12 + Math.round(Math.sin(x * 0.28 - phase * 1.0 + 2.5) * 1.3);

      for (let y = h_back; y < panel_height; y++) {
        if (y === h_back) {
          set_px(buf, x, y, 0x38a8e8, width);
        } else {
          set_px(buf, x, y, 0x0a4b9c, width);
        }
      }
      for (let y = h_mid; y < panel_height; y++) {
        if (y === h_mid) {
          // ยอดคลื่นมีฟองสีขาวเป็นช่วงๆ
          const foam = Math.sin(x * 0.22 + phase + 1.2) < -0.3;
          set_px(buf, x, y, foam ? 0xe8fbff : 0x22c4f5, width);
        } else {
          set_px(buf, x, y, 0x0868b8, width);
        }
      }
      for (let y = h_front; y < panel_height; y++) {
        if (y === h_front) {
          const foam = Math.sin(x * 0.28 - phase + 2.5) < -0.25;
          set_px(buf, x, y, foam ? 0xffffff : 0x62e2ff, width);
        } else {
          set_px(buf, x, y, 0x043278, width);
        }
      }
    }

    // หยดน้ำกระเซ็น (parabola ขึ้น-ลงจากยอดคลื่น)
    for (let i = 0; i < splash_x.length; i++) {
      const t = (f + i * 3) % total_frames;
      if (t < 6) {
        const cx = (splash_x[i] + f * 2) % width;
        const arc = [0, -2, -4, -4, -2, 0][t];
        const spread = [0, 1, 2, 3, 4, 5][t];
        const base_y = 8;
        set_px(buf, cx - spread, base_y + arc, 0xffffff, width);
        set_px(buf, cx + spread, base_y + arc + 1, 0x9ef0ff, width);
        if (t >= 1 && t <= 4) {
          set_px(buf, cx, base_y + arc - 1, 0xffffff, width);
        }
      }
    }

    frames.push({ pixels: buf, cs: 14 });
  }
  return build_scene("ocean-waves", "คลื่นทะเล", frames, encode_gif);
}

export function builtin_scenes(width: Width, encode_gif: EncodeGif, render_pixel_text: RenderText): BuiltinScene[] {
  return [
    scene_xmas_tree(width, encode_gif),
    scene_santa_reindeer(width, encode_gif),
    scene_snowman(width, encode_gif),
    scene_merry_xmas(width, encode_gif, render_pixel_text),
    scene_ocean_waves(width, encode_gif),
  ];
}
