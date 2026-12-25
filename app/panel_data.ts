import { compile_clip, inspect_clip, text_clip, type Clip } from "./media";
import { encode_gif } from "./gif_codec";
import { builtin_scenes } from "./default_scenes";
import { render_pixel_text } from "./pixel_font";
import type { ClockModeOptions } from "./ipixel_ble";
import { is_record, type Change, type Item } from "./room_types";

export type Asset = Clip & { id: string; name: string; custom?: boolean };
export type Entry = { id: string; amount: number };
export type Playlist = { id: string; name: string; entries: Entry[] };
export type DeviceClip = { name: string; clip: Clip };
export type ModeProps = {
  items: Item[]; assets: Asset[]; lists: Playlist[]; width: 48 | 96; connected: boolean;
  save: (change: Change) => Promise<void>; preview: (clip: Clip) => void;
  send: (clip: Clip) => Promise<void>; notice: (message: string) => void;
  lock: (active: boolean) => void; show: (slot: number) => Promise<void>;
  set_clock: (options: ClockModeOptions) => Promise<void>;
  replace_slots: (name: string, clips: DeviceClip[]) => Promise<void>;
  install: (name: string, clips: DeviceClip[]) => void;
};
export const seconds = (ms: number) => `${Number((ms / 1000).toFixed(2))} วิ`;
export const message = (error: unknown) => error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ";
export const slots = [1, 2, 3, 4, 5];
export const samples = ["red", "green", "white", "yellow", "blue"];
export const demo: Playlist = { id: "demo", name: "นับเลข 5 สี", entries: samples.map(id => ({ id, amount: 1 })) };

export function find_slot(items: Item[], slot: number) {
  return items.find(item => item.kind === "slot" && item.item_key === String(slot))?.body;
}

export function custom_assets(items: Item[]): Asset[] {
  return items.flatMap(({ kind, item_key, body }) => {
    const { name, src, ms, animated } = body;
    if (kind !== "content" || !item_key.startsWith("user-") || typeof name !== "string" ||
        typeof src !== "string" || !/^data:image\/(gif|png);base64,/.test(src) ||
        typeof ms !== "number" || typeof animated !== "boolean" || (animated && ms <= 0)) return [];
    return [{ id: item_key, name, src, ms, animated, custom: true }];
  });
}

export function playlists(items: Item[]): Playlist[] {
  return items.flatMap(({ kind, item_key, body }) => {
    const { name, entries } = body;
    if (kind !== "playlist" || typeof name !== "string" || !Array.isArray(entries) || !entries.length || entries.length > 5 ||
        !entries.every(e => is_record(e) && typeof e.id === "string" && typeof e.amount === "number" &&
          Number.isInteger(e.amount) && e.amount >= 1 && e.amount <= 999)) return [];
    return [{ id: item_key, name, entries }];
  });
}

export function resolve_entries(entries: Entry[], assets: Asset[]) {
  return entries.map(({ id, amount }) => {
    const clip = assets.find(a => a.id === id);
    if (!clip) throw new Error("ไม่พบสื่อในคลัง เลือกสื่อใหม่");
    return { clip, amount };
  });
}

// Avoid re-encoding known-good one-pass GIFs already tested on the panel.
export async function build_part(clip: Clip, amount: number) {
  return clip.animated && amount === 1 ? clip : compile_clip([{ clip, amount }]);
}

export async function default_assets(width: 48 | 96): Promise<Asset[]> {
  const labels = ["แดง", "เขียว", "ขาว", "เหลือง", "น้ำเงิน"];
  const originals = await Promise.allSettled([...samples, "comet"].map(async (id, index) => ({
    id, name: id === "comet" ? "ดาวหางสีรุ้ง" : `นับเลข · ${labels[index]}`,
    ...await inspect_clip(id === "comet" ? "/rainbow-comet.gif" : `/slot-playlist/count-${id}.gif`),
  })));
  const greetings = await Promise.all([
    ["open", "เปิดร้านแล้ว", "#ffcc7c"], ["brew", "กำลังชง", "#ffffff"], ["ready", "ได้แล้วจ้า", "#73ffbe"],
    ["thanks", "ขอบคุณครับ", "#ff766a"], ["newyear", "สวัสดีปีใหม่", "#ffe589"], ["birthday", "สุขสันต์วันเกิด", "#ff99bf"],
  ].map(async ([id, name, color]) => {
    return { id, name, ...await text_clip(name, color, "still", 0, width, "PixelThai") };
  }));
  return [coffee(width), ...builtin_scenes(width, encode_gif, render_pixel_text), ...greetings, ...originals.flatMap(r => r.status === "fulfilled" ? [r.value] : [])];
}

// Small original pixel illustration, encoded locally so the preview and BLE use the same frames.
function coffee(width: number): Asset {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 16;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const letters: Record<string, number[]> = {
    C: [15,16,16,16,16,16,15], O: [14,17,17,17,17,17,14], F: [31,16,16,30,16,16,16],
    E: [31,16,16,30,16,16,31],
  };
  const frames = [0,1,2,3].map(step => {
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, 96, 16);
    const x = width === 96 ? 4 : 0;
    ctx.fillStyle = "#ff674e";
    for (let i = 0; i < 3; i++) for (let y = 0; y < 4; y++) {
      ctx.fillRect(x + 2 + 3*i + Number((step + y + i) % 4 < 2), y, 1, 1);
    }
    ctx.fillStyle = "#ffdfad";
    ctx.fillRect(x, 5, 11, 6); ctx.fillRect(x + 1, 11, 9, 2);
    ctx.fillRect(x + 11, 6, 2, 1); ctx.fillRect(x + 12, 7, 1, 3); ctx.fillRect(x + 11, 10, 2, 1);
    ctx.fillRect(x, 14, 12, 1);
    ctx.fillStyle = "#ff674e";
    ctx.fillRect(x+3, 7, 2, 2); ctx.fillRect(x+6, 7, 2, 2); ctx.fillRect(x+4, 8, 3, 2); ctx.fillRect(x+5, 10, 1, 1);
    ctx.fillStyle = "#fff5e0";
    ctx.save();
    ctx.translate(x + (width === 96 ? 19 : 13), width === 96 ? 1 : 5);
    const unit = width === 96 ? 2 : 1;
    ctx.scale(unit, unit);
    [..."COFFEE"].forEach((letter, i) => letters[letter].forEach((row, y) => {
      for (let bit = 0; bit < 5; bit++) if (row & (16 >> bit)) ctx.fillRect(i * 6 + bit, y, 1, 1);
    }));
    ctx.restore();
    return { pixels: ctx.getImageData(0,0,96,16).data, cs: 25 };
  });
  return { id: "coffee", name: "กาแฟร้อน", animated: true, ms: 1000,
    src: `data:image/gif;base64,${btoa(String.fromCharCode(...encode_gif(frames)))}` };
}
