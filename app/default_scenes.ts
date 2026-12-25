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

function build_scene(id: string, name: string, category: SceneCategory, frames: Frame[], encode_gif: EncodeGif): BuiltinScene {
  const bytes = encode_gif(frames);
  if (bytes.length > byte_limit) {
    throw new Error(`Builtin scene ${id} exceeds 12 KiB (${bytes.length} B)`);
  }
  const ms = frames.reduce((sum, f) => sum + f.cs * 10, 0);
  return { id, name, category, animated: true, ms, src: `data:image/gif;base64,${to_base64(bytes)}` };
}

// === หมวดเทศกาล (festival) ===

// 1. ต้นคริสต์มาส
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
  const snow_seeds = width === 96 ? [3, 11, 19, 28, 37, 45, 54, 63, 72, 81, 89, 94] : [3, 10, 18, 29, 38, 45];
  const trees = width === 96 ? [14, 42, 70] : [18];
  const frames: Frame[] = [];

  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    rect(buf, 0, 15, width, 1, 0xd8f0ff, width);
    for (let i = 0; i < snow_seeds.length; i++) {
      set_px(buf, (snow_seeds[i] + ((f + i) % 2)) % width, (f * 2 + i * 3) % 15, 0xffffff, width);
    }
    const pal: Record<string, number> = {
      "*": f % 2 === 0 ? 0xffea4a : 0xffffff,
      g: 0x16a83a,
      b: 0x8a4b1f,
      "1": f % 2 === 0 ? 0xff2a2a : 0xffe040,
      "2": f % 2 === 0 ? 0x40d8ff : 0xff40b0,
      "3": f % 2 === 0 ? 0xffe040 : 0xff2a2a,
    };
    for (const tx of trees) {
      sprite(buf, tx, 1, tree_rows, pal, width);
      rect(buf, tx - 3, 12, 3, 3, 0xff2a2a, width);
      rect(buf, tx - 2, 12, 1, 3, 0xffea4a, width);
      rect(buf, tx + 11, 13, 3, 2, 0x3088ff, width);
      rect(buf, tx + 12, 13, 1, 2, 0xffffff, width);
    }
    frames.push({ pixels: buf, cs: 22 });
  }
  return build_scene("xmas-tree", "ต้นคริสต์มาส", "festival", frames, encode_gif);
}

// 2. ซานต้า & กวางเรนเดียร์
function scene_santa_reindeer(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const sled_rows = [
    "....rr.....", "...rrrw....", "...pppp....", "...wwww....",
    "..rrrrrr...", ".grrrrrrg..", "ggggggggg..", "..g....g...", "gggggggggg.",
  ];
  const deer_a = [
    "......y.y.", ".......y..", "......nnn.", ".....nnnnR",
    ".nnnnnn...", "nnnnnnn...", ".n....n...", "n......n..",
  ];
  const deer_b = [
    "......y.y.", ".......y..", "......nnn.", ".....nnnnR",
    ".nnnnnn...", "nnnnnnn...", "..n..n....", "..n..n....",
  ];
  const pal: Record<string, number> = {
    r: 0xff2424, w: 0xffffff, p: 0xffc89a, g: 0xffc428, n: 0xb86b2a, y: 0xe6c070, R: 0xff1818,
  };
  const step_px = width === 96 ? 4 : 3;
  const total_w = 28;
  const steps = Math.ceil((width + total_w) / step_px);
  const frames: Frame[] = [];

  for (let f = 0; f < steps; f++) {
    const buf = make_buffer();
    for (let i = 0; i < (width === 96 ? 12 : 6); i++) {
      set_px(buf, (i * 11 + f * 2) % width, (i * 5 + f) % 15, i % 3 === 0 ? 0xffe880 : 0xd8f0ff, width);
    }
    rect(buf, 0, 15, width, 1, 0xe8f6ff, width);
    const x = -total_w + f * step_px;
    const bob = f % 2;
    sprite(buf, x, 5 + bob, sled_rows, pal, width);
    rect(buf, x + 10, 10 + bob, 6, 1, 0xffd050, width);
    sprite(buf, x + 16, 6 - bob, f % 2 === 0 ? deer_a : deer_b, { ...pal, R: f % 2 === 0 ? 0xff1818 : 0xff7070 }, width);
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("santa-reindeer", "ซานต้า & เรนเดียร์", "festival", frames, encode_gif);
}

// 3. ตุ๊กตาหิมะ
function scene_snowman(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const snow_a = [
    "...kkkk...", "...kkkk...", "..rrrrrr..", "...wwww...", "..wbwbww..", "..wwwoww..",
    "..rrrrrr..", "b.wwwwww.b", ".bwwkwwwb.", "..wwwwww..", ".wwwkwwww.", ".wwwwwwww.", "..wwwwww..",
  ];
  const snow_b = [
    "...kkkk...", "...kkkk...", "..rrrrrr..", "...wwww...", "..wbwbww..", "..wwwoww..",
    "b.rrrrrr.b", ".bwwwwwwb.", "..wwkwww..", "..wwwwww..", ".wwwkwwww.", ".wwwwwwww.", "..wwwwww..",
  ];
  const pal: Record<string, number> = { k: 0x303848, r: 0xff2828, w: 0xf4faff, b: 0x182030, o: 0xff8018 };
  const centers = width === 96 ? [16, 44, 72] : [19];
  const frames: Frame[] = [];

  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    rect(buf, 0, 15, width, 1, 0xd8f0ff, width);
    for (let i = 0; i < (width === 96 ? 14 : 7); i++) {
      set_px(buf, (i * 7 + (f % 2)) % width, (i * 3 + f * 2) % 15, 0xffffff, width);
    }
    for (const cx of centers) sprite(buf, cx, 2, f % 2 === 0 ? snow_a : snow_b, pal, width);
    frames.push({ pixels: buf, cs: 26 });
  }
  return build_scene("snowman", "ตุ๊กตาหิมะ", "festival", frames, encode_gif);
}

// 4. Merry Christmas
function scene_merry_xmas(width: Width, encode_gif: EncodeGif, render_pixel_text: RenderText): BuiltinScene {
  const rendered = render_pixel_text("MERRY CHRISTMAS");
  const mini_tree = ["..*..", "..g..", ".ggg.", "ggggg", "..b.."];
  const scroll_len = rendered.width + 18;
  const step_px = width === 96 ? 6 : 5;
  const total_steps = Math.ceil((width + scroll_len) / step_px);
  const colors = [0xff2e38, 0x26e65a, 0xffd94a, 0xffffff];
  const frames: Frame[] = [];

  for (let f = 0; f < total_steps; f++) {
    const buf = make_buffer();
    for (let i = 0; i < (width === 96 ? 10 : 5); i++) {
      set_px(buf, (i * 13 + f * 2) % width, (i * 5 + f) % 16, i % 2 === 0 ? 0xffe870 : 0xb8e4ff, width);
    }
    const start_x = width - f * step_px;
    const tpal = { "*": f % 2 === 0 ? 0xffea4a : 0xffffff, g: 0x1ac84a, b: 0x8a4b1f };
    sprite(buf, start_x, 8, mini_tree, tpal, width);
    for (let y = 0; y < panel_height; y++) {
      for (let x = 0; x < rendered.width; x++) {
        if (rendered.mask[y * rendered.width + x]) {
          set_px(buf, start_x + 8 + x, y, colors[(Math.floor(x / 6) + Math.floor(f / 2)) % colors.length], width);
        }
      }
    }
    sprite(buf, start_x + 11 + rendered.width, 8, mini_tree, tpal, width);
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("merry-xmas", "Merry Christmas", "festival", frames, encode_gif);
}

// 5. เทียนพรรษา (เปลวไฟพริ้วไหว + แสงทอง + ฐานบัว)
function scene_khao_phansa(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const spots = width === 96 ? [18, 45, 72] : [20];
  const frames: Frame[] = [];
  for (let f = 0; f < 6; f++) {
    const buf = make_buffer();
    const sway = [0, 1, 0, -1, 0, 1][f];
    for (const cx of spots) {
      // แสงเรืองรอบเปลวไฟ
      if (f % 2 === 0) {
        set_px(buf, cx - 2, 2, 0x704800, width);
        set_px(buf, cx + 6, 2, 0x704800, width);
        set_px(buf, cx + 2, 0, 0xffe870, width);
      }
      // เปลวไฟ
      set_px(buf, cx + 2 + sway, 1, 0xff8010, width);
      rect(buf, cx + 1 + Math.min(0, sway), 2, 3, 2, 0xffb820, width);
      set_px(buf, cx + 2, 3, 0xffffff, width);
      set_px(buf, cx + 2, 4, 0xffe870, width);
      // ลำเทียนสีเหลืองทอง
      rect(buf, cx + 1, 5, 3, 8, 0xffd028, width);
      rect(buf, cx + 1, 6, 1, 6, 0xfff08a, width);
      // ฐานบัว
      rect(buf, cx - 1, 13, 7, 1, 0xd4881c, width);
      rect(buf, cx, 14, 5, 2, 0xa86010, width);
    }
    frames.push({ pixels: buf, cs: 18 });
  }
  return build_scene("khao-phansa", "เทียนพรรษา", "festival", frames, encode_gif);
}

// 6. ลอยกระทง (กระทงลอยน้ำ + เทียนไหว + ผิวน้ำระยิบระยับ)
function scene_loy_krathong(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const krathong = [
    "....y....",
    "...ywy...",
    "....d....",
    "..p.d.p..",
    ".ggggggg.",
    "ggggggggg",
    ".ggggggg.",
  ];
  const count = width === 96 ? 3 : 1;
  const frames: Frame[] = [];
  for (let f = 0; f < 10; f++) {
    const buf = make_buffer();
    // ดาวบนฟ้า
    for (let i = 0; i < (width === 96 ? 8 : 4); i++) {
      set_px(buf, (i * 12 + 3) % width, (i * 2) % 5, (i + f) % 3 === 0 ? 0xffe878 : 0x506898, width);
    }
    // ผิวน้ำ
    for (let x = 0; x < width; x++) {
      for (let y = 12; y < 16; y++) {
        const sparkle = (x + y * 3 + f * 2) % 9 === 0;
        set_px(buf, x, y, sparkle ? 0x70d8ff : y === 12 ? 0x1658a8 : 0x0a3068, width);
      }
    }
    // กระทงลอยไปทางขวาเบาๆ
    const pal: Record<string, number> = {
      y: f % 2 === 0 ? 0xffc420 : 0xff8c18,
      w: 0xffffff,
      d: 0xffe480,
      p: 0xff66aa,
      g: 0x1ca83c,
    };
    for (let k = 0; k < count; k++) {
      const kx = (Math.floor((k * width) / count) + f * 2) % (width + 10) - 9;
      const ky = 6 + ((f + k) % 2);
      sprite(buf, kx, ky, krathong, pal, width);
    }
    frames.push({ pixels: buf, cs: 20 });
  }
  return build_scene("loy-krathong", "ลอยกระทง", "festival", frames, encode_gif);
}

// 7. วาเลนไทน์ (หัวใจเต้นตุบๆ + หัวใจเล็กลอยขึ้น)
function scene_valentine(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const heart_big = [
    "..rrr...rrr..", ".rrrrr.rrrrr.", "rrwwrrrrrrrrr", "rrrrrrrrrrrrr",
    ".rrrrrrrrrrr.", "..rrrrrrrrr..", "...rrrrrrr...", "....rrrrr....", ".....rrr.....", "......r......",
  ];
  const heart_sm = [
    ".............", "...rr...rr...", "..rwrr.rrrr..", "..rrrrrrrrr..",
    "...rrrrrrr...", "....rrrrr....", ".....rrr.....", "......r......", ".............", ".............",
  ];
  const mini = ["r.r", "rrr", ".r."];
  const centers = width === 96 ? [16, 42, 68] : [18];
  const frames: Frame[] = [];

  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    const big = f % 2 === 0;
    for (const cx of centers) {
      sprite(buf, cx, 3, big ? heart_big : heart_sm, { r: 0xff2458, w: 0xffb0c8 }, width);
    }
    // หัวใจจิ๋วลอยขึ้น
    const floaters = width === 96 ? [4, 32, 58, 86] : [4, 38];
    for (let i = 0; i < floaters.length; i++) {
      const fy = (14 - ((f * 2 + i * 4) % 14));
      sprite(buf, floaters[i], fy, mini, { r: 0xff70a8 }, width);
    }
    frames.push({ pixels: buf, cs: 22 });
  }
  return build_scene("valentine", "วาเลนไทน์", "festival", frames, encode_gif);
}

// 8. ฮัลโลวีน (ฟักทองตากะพริบ + ผีน้อยลอย)
function scene_halloween(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const pumpkin = [
    "....gg....",
    "..oooooo..",
    ".oooooooo.",
    "oooyoooyoo",
    "oooooooooo",
    "ooyyyyyyoo",
    ".ooyyoyoo.",
    "..oooooo..",
  ];
  const ghost = [
    "..wwww..",
    ".wwwwww.",
    "wwkwwkww",
    "wwwwwwww",
    "wwwwwwww",
    "w.ww.w.w",
  ];
  const frames: Frame[] = [];
  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    const px = width === 96 ? [12, 72] : [6];
    const glow = f % 2 === 0 ? 0xffe840 : 0xff5810;
    for (const x of px) {
      sprite(buf, x, 7, pumpkin, { g: 0x26a838, o: 0xff7810, y: glow }, width);
    }
    // ผีน้อยลอยตรงกลาง
    const gx = width === 96 ? 40 + Math.round(Math.sin(f * 0.8) * 6) : 28 + (f % 3);
    const gy = 3 + (f % 2);
    sprite(buf, gx, gy, ghost, { w: 0xe8f0ff, k: 0x181828 }, width);
    // ค้างคาวจิ๋วด้านบน
    const bx = (f * 6) % width;
    set_px(buf, bx, 2, 0xa855f7, width);
    set_px(buf, bx + 1, 3, 0xa855f7, width);
    set_px(buf, bx + 2, 2, 0xa855f7, width);
    frames.push({ pixels: buf, cs: 24 });
  }
  return build_scene("halloween", "ฮัลโลวีน", "festival", frames, encode_gif);
}

// 9. สงกรานต์ (น้ำสาดกระจาย + ดอกไม้สีสด)
function scene_songkran(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const flower = [".p.", "pyp", ".p."];
  const frames: Frame[] = [];
  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    // คลื่นน้ำสาดล่าง
    for (let x = 0; x < width; x++) {
      const h = 12 + Math.round(Math.sin(x * 0.3 + f * 0.9) * 1.5);
      for (let y = h; y < 16; y++) {
        set_px(buf, x, y, y === h ? 0xffffff : 0x22c4ff, width);
      }
    }
    // หยดน้ำสาดพุ่งเป็นสาย
    const jets = width === 96 ? [16, 48, 80] : [14, 34];
    for (let j = 0; j < jets.length; j++) {
      const t = (f + j * 2) % 8;
      const cx = jets[j];
      for (let d = -3; d <= 3; d++) {
        const dx = cx + d * (t + 1);
        const dy = Math.max(1, 11 - Math.abs(4 - t) * 2 + Math.abs(d));
        set_px(buf, dx, dy, d % 2 === 0 ? 0xffffff : 0x5ce1ff, width);
      }
    }
    // ดอกไม้สงกรานต์สีสด
    const fl = width === 96 ? [6, 30, 62, 88] : [4, 24, 42];
    const cols = [0xff4da6, 0xffd028, 0xff6b2b, 0x38e868];
    for (let i = 0; i < fl.length; i++) {
      sprite(buf, fl[i], 2 + ((f + i) % 3), flower, { p: cols[i % cols.length], y: 0xffffff }, width);
    }
    frames.push({ pixels: buf, cs: 16 });
  }
  return build_scene("songkran", "สงกรานต์", "festival", frames, encode_gif);
}

// 10. ตรุษจีน (โคมแดงพู่ทองแกว่ง + ประกายทอง)
function scene_chinese_newyear(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const lantern = [
    "...gg...",
    "..rrrr..",
    ".rryyrr.",
    "rryyyyrr",
    "rrryyrrr",
    ".rrrrrr.",
    "..gggg..",
    "...yy...",
    "...y....",
  ];
  const spots = width === 96 ? [14, 44, 74] : [10, 30];
  const frames: Frame[] = [];
  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    // ราวแขวนโคมสีทองด้านบน
    rect(buf, 0, 1, width, 1, 0xffc428, width);
    const sway = [0, 1, 1, 0, -1, -1, 0, 0][f];
    for (const sx of spots) {
      set_px(buf, sx + 3, 2, 0xffd240, width);
      sprite(buf, sx + sway, 3, lantern, { r: 0xff1e1e, g: 0xffc828, y: 0xffe860 }, width);
    }
    // ประกายทองกะพริบ
    for (let i = 0; i < (width === 96 ? 8 : 4); i++) {
      if ((i + f) % 2 === 0) {
        set_px(buf, (i * 11 + 5) % width, 4 + (i * 3) % 10, 0xffe048, width);
      }
    }
    frames.push({ pixels: buf, cs: 22 });
  }
  return build_scene("chinese-newyear", "ตรุษจีน", "festival", frames, encode_gif);
}

// 11. ไหว้เจ้า (กระถางธูปทอง ธูป 3 ดอกควันลอย + เทียนแดงคู่ + ส้มมงคล)
function scene_wai_chao(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const mid = Math.floor(width / 2);
  const frames: Frame[] = [];
  for (let f = 0; f < 8; f++) {
    const buf = make_buffer();
    // โต๊ะแดงล่าง
    rect(buf, 0, 15, width, 1, 0xa81414, width);
    // กระถางธูปทองตรงกลาง
    rect(buf, mid - 5, 11, 10, 4, 0xd49420, width);
    rect(buf, mid - 6, 10, 12, 1, 0xffd040, width);
    // ธูป 3 ดอก + ปลายแดง
    for (const dx of [-3, 0, 3]) {
      rect(buf, mid + dx, 6, 1, 4, 0xc87838, width);
      set_px(buf, mid + dx, 5, f % 2 === 0 ? 0xff3010 : 0xff8020, width);
      // ควันธูปลอยพริ้ว
      const smoke_x = mid + dx + ((f + Math.abs(dx)) % 2 === 0 ? 0 : 1);
      set_px(buf, smoke_x, 3 - (f % 2), 0x8898b0, width);
      set_px(buf, smoke_x + 1, 1 + (f % 2), 0x586880, width);
    }
    // เทียนแดงคู่ซ้าย-ขวา
    const candle_dx = width === 96 ? 18 : 13;
    for (const cx of [mid - candle_dx, mid + candle_dx]) {
      rect(buf, cx, 7, 2, 8, 0xff2020, width);
      set_px(buf, cx + (f % 2), 4, 0xff9010, width);
      rect(buf, cx, 5, 2, 2, 0xffe850, width);
    }
    // ส้มมงคล (96px)
    if (width === 96) {
      for (const ox of [mid - 32, mid + 28]) {
        rect(buf, ox, 11, 4, 4, 0xff8810, width);
        set_px(buf, ox + 1, 10, 0x26c840, width);
      }
    }
    frames.push({ pixels: buf, cs: 22 });
  }
  return build_scene("wai-chao", "ไหว้เจ้า", "festival", frames, encode_gif);
}

// === หมวดทั่วไป (general) ===

// 12. คลื่นทะเลน้ำกระเซ็น
function scene_ocean_waves(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const frames: Frame[] = [];
  const total_frames = 12;
  const splash_x = width === 96 ? [14, 38, 62, 84] : [10, 26, 40];

  for (let f = 0; f < total_frames; f++) {
    const buf = make_buffer();
    const phase = (f / total_frames) * Math.PI * 2;
    for (let x = 0; x < width; x++) {
      const h_back = 7 + Math.round(Math.sin(x * 0.16 - phase) * 1.6);
      const h_mid = 10 + Math.round(Math.sin(x * 0.22 + phase + 1.2) * 1.7);
      const h_front = 12 + Math.round(Math.sin(x * 0.28 - phase + 2.5) * 1.3);
      for (let y = h_back; y < panel_height; y++) set_px(buf, x, y, y === h_back ? 0x38a8e8 : 0x0a4b9c, width);
      for (let y = h_mid; y < panel_height; y++) {
        const foam = Math.sin(x * 0.22 + phase + 1.2) < -0.3;
        set_px(buf, x, y, y === h_mid ? (foam ? 0xe8fbff : 0x22c4f5) : 0x0868b8, width);
      }
      for (let y = h_front; y < panel_height; y++) {
        const foam = Math.sin(x * 0.28 - phase + 2.5) < -0.25;
        set_px(buf, x, y, y === h_front ? (foam ? 0xffffff : 0x62e2ff) : 0x043278, width);
      }
    }
    for (let i = 0; i < splash_x.length; i++) {
      const t = (f + i * 3) % total_frames;
      if (t < 6) {
        const cx = (splash_x[i] + f * 2) % width;
        const arc = [0, -2, -4, -4, -2, 0][t];
        const spread = [0, 1, 2, 3, 4, 5][t];
        set_px(buf, cx - spread, 8 + arc, 0xffffff, width);
        set_px(buf, cx + spread, 9 + arc, 0x9ef0ff, width);
        if (t >= 1 && t <= 4) set_px(buf, cx, 7 + arc, 0xffffff, width);
      }
    }
    frames.push({ pixels: buf, cs: 14 });
  }
  return build_scene("ocean-waves", "คลื่นทะเล", "general", frames, encode_gif);
}

// 13. อีควอไลเซอร์ (แท่งเสียงดนตรีหลากสีเด้งขึ้นลง)
function scene_equalizer(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const bar_w = 3;
  const step = 4;
  const bars = Math.floor(width / step);
  const frames: Frame[] = [];
  for (let f = 0; f < 10; f++) {
    const buf = make_buffer();
    for (let b = 0; b < bars; b++) {
      const h = 3 + Math.round((Math.sin(b * 0.7 + f * 0.63) + Math.cos(b * 1.3 - f * 1.26) + 2) * 3.1);
      for (let y = 15; y >= Math.max(1, 16 - h); y--) {
        const col = y <= 4 ? 0xff3b30 : y <= 8 ? 0xffd60a : 0x34c759;
        rect(buf, b * step, y, bar_w, 1, col, width);
      }
    }
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("equalizer", "อีควอไลเซอร์", "general", frames, encode_gif);
}

// === หมวดอื่นๆ (other) ===

// 14. ดาวหางสีรุ้ง (เต็มทั้งสองฝั่ง 96px และรองรับ 48px!)
function scene_rainbow_comet(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const rainbow = [0xff2a2a, 0xff8c18, 0xffe030, 0x28e050, 0x28c8ff, 0x4a6aff, 0xc84aff];
  const steps = width === 96 ? 24 : 16;
  const step_x = width / steps;
  const frames: Frame[] = [];
  for (let f = 0; f < steps; f++) {
    const buf = make_buffer();
    const head1 = Math.floor(f * step_x);
    const head2 = width - 1 - head1;
    // ดาวหางแถวบนวิ่งซ้าย -> ขวา
    for (let t = 0; t < 18; t++) {
      const x = (head1 - t + width) % width;
      const col = t === 0 ? 0xffffff : rainbow[Math.floor((t + f) / 2) % rainbow.length];
      const thick = t < 3 ? 3 : t < 10 ? 2 : 1;
      rect(buf, x, 3 + Math.floor((3 - thick) / 2), 1, thick, col, width);
    }
    // ดาวหางแถวล่างวิ่งขวา -> ซ้าย (สวนกันเต็มทั้งสองฝั่ง!)
    for (let t = 0; t < 18; t++) {
      const x = (head2 + t) % width;
      const col = t === 0 ? 0xffffff : rainbow[Math.floor((t + f + 3) / 2) % rainbow.length];
      const thick = t < 3 ? 3 : t < 10 ? 2 : 1;
      rect(buf, x, 10 + Math.floor((3 - thick) / 2), 1, thick, col, width);
    }
    frames.push({ pixels: buf, cs: 8 });
  }
  return build_scene("comet", "ดาวหางสีรุ้ง", "other", frames, encode_gif);
}

// 15. พลุสีรุ้ง
function scene_fireworks(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const bursts = width === 96
    ? [{ x: 20, y: 6, c: 0xff3b58, o: 0 }, { x: 48, y: 5, c: 0xffd60a, o: 4 }, { x: 76, y: 7, c: 0x38d0ff, o: 8 }]
    : [{ x: 14, y: 6, c: 0xff3b58, o: 0 }, { x: 34, y: 5, c: 0xffd60a, o: 6 }];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const frames: Frame[] = [];

  for (let f = 0; f < 12; f++) {
    const buf = make_buffer();
    for (const b of bursts) {
      const t = (f + b.o) % 12;
      if (t < 3) {
        // พุ่งขึ้น
        const ry = 15 - t * 3;
        set_px(buf, b.x, ry, 0xffffff, width);
        set_px(buf, b.x, ry + 1, b.c, width);
      } else if (t < 9) {
        // แตกกระจาย
        const r = t - 2;
        for (const [dx, dy] of dirs) {
          set_px(buf, b.x + dx * r, b.y + dy * r, t > 6 ? 0xffffff : b.c, width);
        }
      }
    }
    frames.push({ pixels: buf, cs: 14 });
  }
  return build_scene("fireworks", "พลุสีรุ้ง", "other", frames, encode_gif);
}

// 16. เมทริกซ์ฝนเขียว
function scene_matrix_rain(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const cols = width === 96 ? 24 : 12;
  const frames: Frame[] = [];
  for (let f = 0; f < 12; f++) {
    const buf = make_buffer();
    for (let c = 0; c < cols; c++) {
      const x = c * 4 + (c % 2);
      const head = (f * 2 + c * 5) % 20;
      for (let t = 0; t < 6; t++) {
        const y = head - t;
        const col = t === 0 ? 0xd8ffd8 : t < 3 ? 0x22e848 : 0x0a6820;
        set_px(buf, x, y, col, width);
      }
    }
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("matrix-rain", "เมทริกซ์", "other", frames, encode_gif);
}

// 17. แพ็กแมนไล่งับผี
function scene_pacman(width: Width, encode_gif: EncodeGif): BuiltinScene {
  const pac_open = [
    "..yyyy..", ".yyyyyy.", "yyyyy...", "yyyy....", "yyyy....", "yyyyy...", ".yyyyyy.", "..yyyy..",
  ];
  const pac_close = [
    "..yyyy..", ".yyyyyy.", "yyyyyyyy", "yyyyyyyy", "yyyyyyyy", "yyyyyyyy", ".yyyyyy.", "..yyyy..",
  ];
  const ghost = [
    "..bbbb..", ".bbbbbb.", "bbwbbwbb", "bbbbbbbb", "bbbbbbbb", "b.bb.b.b",
  ];
  const step_px = width === 96 ? 6 : 4;
  const steps = Math.ceil((width + 24) / step_px);
  const frames: Frame[] = [];

  for (let f = 0; f < steps; f++) {
    const buf = make_buffer();
    const px = -10 + f * step_px;
    // จุดอาหารที่ยังไม่ถูกงับ
    for (let dx = 4; dx < width; dx += 6) {
      if (dx > px + 6) rect(buf, dx, 7, 2, 2, 0xffe4b8, width);
    }
    sprite(buf, px, 4, f % 2 === 0 ? pac_open : pac_close, { y: 0xffe020 }, width);
    sprite(buf, px + 14, 5, ghost, { b: 0x3088ff, w: 0xffffff }, width);
    frames.push({ pixels: buf, cs: 12 });
  }
  return build_scene("pacman", "แพ็กแมน", "other", frames, encode_gif);
}

export function builtin_scenes(width: Width, encode_gif: EncodeGif, render_pixel_text: RenderText): BuiltinScene[] {
  return [
    // เทศกาล
    scene_xmas_tree(width, encode_gif),
    scene_santa_reindeer(width, encode_gif),
    scene_snowman(width, encode_gif),
    scene_merry_xmas(width, encode_gif, render_pixel_text),
    scene_khao_phansa(width, encode_gif),
    scene_loy_krathong(width, encode_gif),
    scene_valentine(width, encode_gif),
    scene_halloween(width, encode_gif),
    scene_songkran(width, encode_gif),
    scene_chinese_newyear(width, encode_gif),
    scene_wai_chao(width, encode_gif),
    // ทั่วไป
    scene_ocean_waves(width, encode_gif),
    scene_equalizer(width, encode_gif),
    // อื่นๆ
    scene_rainbow_comet(width, encode_gif),
    scene_fireworks(width, encode_gif),
    scene_matrix_rain(width, encode_gif),
    scene_pacman(width, encode_gif),
  ];
}
