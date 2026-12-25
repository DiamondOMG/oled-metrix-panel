"use client";

import {
  byte_limit, encode_gif, frame_limit, gif_overhead, panel_height, panel_width, read_gif, type Frame,
} from "./gif_codec";
import { can_pixel_render, render_pixel_text } from "./pixel_font";

/** ms is one encoded GIF pass, not wall-clock playback on the device.
 * PNG has no intrinsic duration (0). animated selects the BLE format, so
 * even a playlist containing only one still is sent as a GIF. */
export type Clip = { src: string; ms: number; animated: boolean };

type Width = 48 | 96;
type Bytes = Uint8Array<ArrayBuffer>;
const png_type = "image/png";
const gif_type = "image/gif";
const max_upload = 8 * 1024 * 1024;

function too_large(): never {
  throw new Error("ไฟล์สำหรับจอเกิน 12 KiB ลองลดจำนวนเฟรมหรือจำนวนรอบ");
}

function invalid(): never {
  throw new Error("ต้องเป็นไฟล์ PNG หรือ GIF ที่ถูกต้อง");
}

function canvas(width: number = panel_width) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = panel_height;
  const ctx = element.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("เบราว์เซอร์ไม่รองรับ Canvas");
  return ctx;
}

function panel(width: Width) {
  if (width !== 48 && width !== 96) throw new Error("ความกว้างต้องเป็น 48 หรือ 96 พิกเซล");
  const ctx = canvas();
  ctx.fillRect(0, 0, panel_width, panel_height);
  ctx.beginPath();
  ctx.rect(0, 0, width, panel_height);
  ctx.clip();
  return ctx;
}

function pixels(ctx: CanvasRenderingContext2D) {
  return ctx.getImageData(0, 0, panel_width, panel_height).data;
}

// Check the complete container, not just the signature: decoders can ignore
// damaged CRCs and missing end chunks. Animated PNG isn't a supported input.
function read_png(bytes: Bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) invalid();
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let has_data = false;
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const size = view.getUint32(pos);
    const end = pos + 8 + size;
    if (end + 4 > bytes.length) invalid();
    const chunk = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (chunk === "acTL") throw new Error("ไม่รองรับ APNG กรุณาใช้ GIF สำหรับภาพเคลื่อนไหว");
    let crc = -1;
    for (let i = pos + 4; i < end; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    if ((~crc >>> 0) !== view.getUint32(end)) invalid();
    pos = end + 4;
    if (chunk === "IDAT" && size) has_data = true;
    if (chunk === "IEND") {
      if (size || pos !== bytes.length || !has_data || !width || !height) invalid();
      return { width, height, delays: [] as number[] };
    }
  }
  invalid();
}

function parse(bytes: Bytes, type: string) {
  const animated = bytes[0] === 71;
  if (type && type !== (animated ? gif_type : png_type)) invalid();
  const info = animated ? read_gif(bytes) : read_png(bytes);
  return { bytes, animated, ...info };
}

type Source = ReturnType<typeof parse>;

function metadata(src: string, { animated, delays }: Source): Clip {
  return { src, animated, ms: delays.reduce((sum, cs) => sum + cs * 10, 0) };
}

function from_data_url(src: string) {
  if (src.length > 22 + byte_limit * 4 / 3) too_large();
  const match = /^data:(image\/(?:png|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match || match[2].length % 4) invalid();
  const binary = atob(match[2]);
  if (binary.length > byte_limit) too_large();
  return parse(Uint8Array.from(binary, ch => ch.charCodeAt(0)), match[1]);
}

async function load(src: string) {
  if (typeof src !== "string") invalid();
  let source: Source;
  if (/^\/(?:rainbow-comet|slot-playlist\/count-[a-z0-9-]+)\.gif$/.test(src)) {
    const response = await fetch(src, { mode: "same-origin", redirect: "error" });
    if (!response.ok) throw new Error(`โหลด GIF ไม่สำเร็จ (${response.status})`);
    if (Number(response.headers.get("content-length")) > byte_limit) too_large();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > byte_limit) too_large();
    source = parse(bytes, gif_type);
  } else {
    source = from_data_url(src);
  }
  if (source.width !== panel_width || source.height !== panel_height) {
    throw new Error("สื่อสำหรับจอต้องมีขนาด 96×16 พิกเซล");
  }
  return source;
}

async function open_png(source: Source) {
  return createImageBitmap(new Blob([source.bytes], { type: png_type }));
}

export async function inspect_clip(src: string): Promise<Clip> {
  const source = await load(src);
  if (!source.animated) (await open_png(source)).close();
  return metadata(src, source);
}

export async function clip_bytes(clip: Clip): Promise<Uint8Array> {
  const source = await load(clip.src);
  if (source.animated !== clip.animated) invalid();
  if (!source.animated) (await open_png(source)).close();
  return source.bytes;
}

function png_clip(ctx: CanvasRenderingContext2D) {
  const src = ctx.canvas.toDataURL(png_type);
  return metadata(src, from_data_url(src));
}

function gif_clip(bytes: Bytes) {
  if (bytes.length > byte_limit) too_large();
  const source = parse(bytes, gif_type);
  return metadata(`data:image/gif;base64,${btoa(String.fromCharCode(...bytes))}`, source);
}

// WebCodecs composites partial frames and applies disposal/transparency before
// we resize. GIF conversion needs Chrome in a secure context (HTTPS/localhost).
async function render(source: Source, width: Width) {
  const ctx = panel(width);
  const scale = Math.min(width / source.width, panel_height / source.height);
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  ctx.imageSmoothingQuality = "high";
  function draw(image: CanvasImageSource) {
    ctx.fillRect(0, 0, width, panel_height);
    ctx.drawImage(image, Math.floor((width - w) / 2), Math.floor((panel_height - h) / 2), w, h);
  }
  const frames: Frame[] = [];
  if (!source.animated) {
    const bitmap = await open_png(source);
    try {
      draw(bitmap);
    } finally {
      bitmap.close();
    }
  } else {
    if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported(gif_type))) {
      throw new Error("เปิดผ่าน HTTPS บน Chrome ที่รองรับ ImageDecoder เพื่อแปลง GIF");
    }
    const decoder = new ImageDecoder({ data: source.bytes, type: gif_type, preferAnimation: true });
    try {
      await decoder.tracks.ready;
      if (decoder.tracks.selectedTrack?.frameCount !== source.delays.length) invalid();
      for (const [frameIndex, cs] of source.delays.entries()) {
        const { image, complete } = await decoder.decode({ frameIndex });
        try {
          if (!complete) invalid();
          draw(image);
          frames.push({ pixels: pixels(ctx), cs });
        } finally {
          image.close();
        }
      }
    } finally {
      decoder.close();
    }
  }
  return { ctx, frames };
}

/** Limit compressed input and decoded work separately for mobile browsers.
 * A single-frame GIF is imported as a still. */
export async function import_clip(file: File, width: Width): Promise<Clip> {
  if (!file.size || file.size > max_upload) throw new Error("เลือกไฟล์ที่ไม่ว่างและไม่เกิน 8 MiB");
  const source = parse(new Uint8Array(await file.arrayBuffer()), file.type);
  if (Math.max(source.width, source.height) > 8192 || source.width * source.height > 16_777_216 ||
      source.width * source.height * source.delays.length > 48_000_000) {
    throw new Error("ภาพต้นฉบับใหญ่เกินไป กรุณาลดความละเอียดก่อนนำเข้า");
  }
  const { ctx, frames } = await render(source, width);
  return frames.length > 1 ? gif_clip(encode_gif(frames)) : png_clip(ctx);
}

export type TextColorMode = "solid" | "pair" | "rainbow";

const rainbow_stops = ["#ff3b30", "#ff9500", "#ffd60a", "#34c759", "#32ade6", "#bf5af2"];

function fill_ink(ctx: CanvasRenderingContext2D, length: number, color: string, color_mode: TextColorMode, color2?: string) {
  if (color_mode === "solid") return color;
  const grad = ctx.createLinearGradient(0, 0, Math.max(1, length), 0);
  if (color_mode === "rainbow") {
    rainbow_stops.forEach((c, i) => grad.addColorStop(i / (rainbow_stops.length - 1), c));
  } else {
    grad.addColorStop(0, color);
    grad.addColorStop(1, color2 && CSS.supports("color", color2) ? color2 : "#38bdf8");
  }
  return grad;
}

/** font is a CSS font-family list or "PixelThai". Uses crisp 1-bit full-pixel rendering
 * with dedicated vertical zones for Thai vowels and tone marks (no faded anti-aliasing). */
export async function text_clip(
  text: string, color: string, motion: "still" | "left" | "right", speed: number, width: Width, font: string,
  color_mode: TextColorMode = "solid", color2?: string,
): Promise<Clip> {
  const ctx = panel(width);
  if (!text.trim() || text.length > 512) throw new Error("กรอกข้อความ 1–512 ตัวอักษร");
  if (!CSS.supports("color", color)) throw new Error("สีข้อความไม่ถูกต้อง");
  if (color_mode === "pair" && color2 && !CSS.supports("color", color2)) throw new Error("สีที่สองไม่ถูกต้อง");

  let strip: CanvasRenderingContext2D;
  let length: number;
  const prefer_pixel = /\bPixelThai\b/.test(font) && can_pixel_render(text);

  if (prefer_pixel) {
    const rendered = render_pixel_text(text);
    const pad = motion === "still" ? 0 : 2;
    length = rendered.width + pad;
    if (length > 4096) throw new Error("ข้อความยาวเกินไป");
    strip = canvas(length);
    strip.fillStyle = fill_ink(strip, length, color, color_mode, color2);
    const ox = Math.floor(pad / 2);
    for (let y = 0; y < panel_height; y++) {
      for (let x = 0; x < rendered.width; x++) {
        if (rendered.mask[y * rendered.width + x]) {
          strip.fillRect(ox + x, y, 1, 1);
        }
      }
    }
  } else {
    let style = `64px ${font.trim() || "sans-serif"}`;
    try {
      await document.fonts.load(style, text);
    } catch {
      // A failed webfont stays failed until reload even after connectivity returns.
      style = "64px sans-serif";
    }
    ctx.font = style;
    const metrics = ctx.measureText(text);
    const left = metrics.actualBoundingBoxLeft;
    const top = metrics.actualBoundingBoxAscent;
    const ink_width = left + metrics.actualBoundingBoxRight;
    const ink_height = top + metrics.actualBoundingBoxDescent;
    if (ink_width <= 0 || ink_height <= 0) throw new Error("ไม่พบตัวอักษรที่แสดงได้");
    const scale = Math.min((panel_height - 2) / ink_height, motion === "still" ? (width - 2) / ink_width : Infinity);
    length = Math.ceil(ink_width * scale) + 2;
    if (length > 4096) throw new Error("ข้อความยาวเกินไป");
    strip = canvas(length);
    strip.font = style;
    strip.fillStyle = "#ffffff";
    strip.save();
    strip.translate((length - ink_width * scale) / 2, (panel_height - ink_height * scale) / 2);
    strip.scale(scale, scale);
    strip.fillText(text, left, top);
    strip.restore();
    // Hard 1-bit alpha threshold: crisp full pixels, no faded anti-aliased edges.
    const ink = strip.getImageData(0, 0, length, panel_height);
    for (let i = 3; i < ink.data.length; i += 4) ink.data[i] = ink.data[i] >= 110 ? 255 : 0;
    strip.putImageData(ink, 0, 0);
    // Paint solid or horizontal gradient strictly onto the 1-bit ink pixels.
    strip.globalCompositeOperation = "source-in";
    strip.fillStyle = fill_ink(strip, length, color, color_mode, color2);
    strip.fillRect(0, 0, length, panel_height);
    strip.globalCompositeOperation = "source-over";
  }

  if (motion === "still") {
    ctx.imageSmoothingEnabled = false;
    if (length <= width) {
      ctx.drawImage(strip.canvas, Math.floor((width - length) / 2), 0);
    } else {
      ctx.drawImage(strip.canvas, 0, 0, length, panel_height, 0, 0, width, panel_height);
    }
    return png_clip(ctx);
  }
  if (motion !== "left" && motion !== "right") invalid();
  const distance = width + length;
  const duration = Math.round(distance * 100 / speed);
  const min_frames = Math.ceil(distance / 8);
  if (!(speed > 0) || !Number.isSafeInteger(duration) || duration < min_frames * 4) {
    throw new Error("ความเร็วไม่ถูกต้องหรือสูงเกินไป");
  }
  // Aim for 2 px steps at normal speed, 1 px for slow text. Avoid skipping
  // more than 8 px or encoding frames shorter than 40 ms on the panel.
  let count = Math.min(frame_limit, distance, Math.floor(duration / 4),
    Math.max(Math.ceil(distance / 2), Math.round(duration / 8)));
  while (count >= min_frames) {
    if (Math.ceil(duration / count) > 65535) throw new Error("ความเร็วต่ำเกินไป");
    const frames: Frame[] = [];
    for (let i = 0; i < count; i++) {
      const offset = Math.round(distance * i / count);
      ctx.fillRect(0, 0, width, panel_height);
      ctx.drawImage(strip.canvas, motion === "left" ? width - offset : offset - length, 0);
      const cs = Math.round(duration * (i + 1) / count) - Math.round(duration * i / count);
      frames.push({ pixels: pixels(ctx), cs });
    }
    const bytes = encode_gif(frames);
    if (bytes.length <= byte_limit) return gif_clip(bytes);
    count = Math.floor(count * (byte_limit - gif_overhead) / (bytes.length - gif_overhead));
  }
  too_large();
}

/** amount = seconds for PNG (rounded to 10 ms), whole passes for GIF.
 * Re-read timing from the actual file; never trust cached clip.ms. */
export async function compile_clip(parts: { clip: Clip; amount: number }[]): Promise<Clip> {
  if (!parts.length) throw new Error("เพิ่มสื่ออย่างน้อยหนึ่งรายการ");
  if (parts.length > frame_limit) too_large();
  const frames: Frame[] = [];
  for (const { clip, amount } of parts) {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("ระบุเวลาหรือจำนวนรอบมากกว่าศูนย์");
    const source = await load(clip.src);
    if (clip.animated !== source.animated) invalid();
    if (source.animated) {
      if (!Number.isSafeInteger(amount)) throw new Error("จำนวนรอบต้องเป็นจำนวนเต็ม");
      if (frames.length + source.delays.length * amount > frame_limit) too_large();
      const pass = (await render(source, panel_width)).frames;
      for (let i = 0; i < amount; i++) frames.push(...pass);
    } else {
      let cs = Math.round(amount * 100);
      if (!cs) throw new Error("ระยะเวลาต้องไม่น้อยกว่า 0.01 วินาที");
      if (frames.length + Math.ceil(cs / 65535) > frame_limit) too_large();
      const still = pixels((await render(source, panel_width)).ctx);
      while (cs > 0) {
        frames.push({ pixels: still, cs: Math.min(cs, 65535) });
        cs -= 65535;
      }
    }
  }
  return gif_clip(encode_gif(frames));
}

/** Build a fast-cycling GIF reel of names (for Lucky Draw) that fits within 12 KiB. */
export async function reel_clip(names: string[], step_ms: number, width: Width): Promise<Clip> {
  if (!names.length) throw new Error("เพิ่มรายชื่อก่อนสุ่ม");
  const cs = Math.max(4, Math.min(65535, Math.round(step_ms / 10)));
  // Shuffle a copy so even when trimmed for the 12 KiB cap, the reel shows varied names.
  const order = [...names];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let limit = Math.min(order.length, frame_limit, 40);
  const rendered = new Map<string, Uint8ClampedArray>();
  async function frame_for(name: string) {
    const cached = rendered.get(name);
    if (cached) return cached;
    const still = await text_clip(name, "#ffffff", "still", 0, width, "PixelThai");
    const source = from_data_url(still.src);
    const data = pixels((await render(source, panel_width)).ctx);
    rendered.set(name, data);
    return data;
  }
  while (limit >= 1) {
    const frames: Frame[] = [];
    for (let i = 0; i < limit; i++) {
      frames.push({ pixels: await frame_for(order[i]), cs });
    }
    const bytes = encode_gif(frames);
    if (bytes.length <= byte_limit) return gif_clip(bytes);
    limit = Math.max(1, Math.min(limit - 1, Math.floor(limit * (byte_limit - gif_overhead) / (bytes.length - gif_overhead))));
    if (limit === 1 && bytes.length > byte_limit) too_large();
  }
  too_large();
}
