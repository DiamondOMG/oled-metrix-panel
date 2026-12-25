"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { connect_panel } from "../ipixel_ble";

const glyphs = [
  ["010", "110", "010", "010", "111"],
  ["111", "001", "111", "100", "111"],
  ["111", "001", "111", "001", "111"],
  ["101", "101", "111", "001", "001"],
];
const animation_rounds = 3;
const rainbow_gif_url = "/rainbow-comet.gif";
const playlist = [
  { slot: 1, file: "count-red.gif", color: "แดง", style: "text-red-400" },
  { slot: 2, file: "count-green.gif", color: "เขียว", style: "text-green-400" },
  { slot: 3, file: "count-white.gif", color: "ขาว", style: "text-white" },
  { slot: 4, file: "count-yellow.gif", color: "เหลือง", style: "text-yellow-300" },
  { slot: 5, file: "count-blue.gif", color: "น้ำเงิน", style: "text-blue-400" },
] as const;
const empty_loop_slot = 6;

function draw_digit(ctx: CanvasRenderingContext2D, digit: number, left: number) {
  ctx.fillStyle = "#fff";
  glyphs[digit - 1].forEach((row, y) => {
    [...row].forEach((pixel, x) => {
      if (pixel === "1") ctx.fillRect(left + x * 2, 3 + y * 2, 2, 2);
    });
  });
}

function draw_red_box(ctx: CanvasRenderingContext2D, left: number, width: number) {
  ctx.fillStyle = "#f00";
  ctx.fillRect(left, 0, width, 16);
  ctx.fillStyle = "#000";
  ctx.fillRect(left + 1, 1, width - 2, 14);
}

function draw_test_frame(canvas: HTMLCanvasElement, highlight?: number) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("เปิด Canvas 2D ไม่สำเร็จ");

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (highlight === undefined) {
    draw_red_box(ctx, 0, 20);
    draw_digit(ctx, 2, 3);
    draw_digit(ctx, 3, 11);
  } else {
    // Four 11-pixel cells fit entirely on the working left half of the test panel.
    draw_red_box(ctx, highlight * 11, 11);
    glyphs.forEach((_, index) => draw_digit(ctx, index + 1, index * 11 + 2));
  }
}

async function canvas_png(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("สร้างไฟล์ PNG จาก Canvas ไม่สำเร็จ"));
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

async function load_playlist_gif(file: string, label: string, signal?: AbortSignal) {
  const response = await fetch(`/slot-playlist/${file}`, { signal });
  if (!response.ok) throw new Error(`โหลด GIF ${label} ไม่สำเร็จ (${response.status})`);
  const gif = new Uint8Array(await response.arrayBuffer());
  const header = new TextDecoder().decode(gif.subarray(0, 6));
  if (gif.length < 14 || gif.length > 12 * 1024 || !["GIF87a", "GIF89a"].includes(header) || gif.at(-1) !== 0x3b) {
    throw new Error(`ไฟล์ GIF ${label} ไม่ถูกต้อง`);
  }
  const screen = new DataView(gif.buffer);
  if (screen.getUint16(6, true) !== 96 || screen.getUint16(8, true) !== 16) {
    throw new Error(`ไฟล์ GIF ${label} ต้องมีขนาด 96×16`);
  }
  return gif;
}

function error_message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export default function Home() {
  const canvas_ref = useRef<HTMLCanvasElement>(null);
  const controller_ref = useRef<AbortController | null>(null);
  const panel_ref = useRef<Awaited<ReturnType<typeof connect_panel>> | null>(null);
  const [device_name, set_device_name] = useState<string | null>(null);
  const [busy, set_busy] = useState(false);
  const [preview, set_preview] = useState<"canvas" | "gif" | "device">("canvas");
  const [slot_input, set_slot_input] = useState("1");
  const slot = Number(slot_input);
  const valid_slot = Number.isInteger(slot) && slot >= 1 && slot <= 255;
  const selected_clip = playlist.find((clip) => clip.slot === slot);
  const [status, set_status] = useState("ยังไม่ได้เชื่อมต่อจอ");

  useEffect(() => {
    try {
      if (canvas_ref.current) draw_test_frame(canvas_ref.current);
    } catch (error) {
      console.warn(error_message(error));
    }
    return () => controller_ref.current?.abort();
  }, []);

  async function connect() {
    const controller = new AbortController();
    controller_ref.current = controller;
    set_busy(true);
    set_status("เลือกจอ LED_BLE ในหน้าต่าง Bluetooth…");
    try {
      const panel = await connect_panel(controller.signal, () => {
        panel_ref.current = null;
        set_device_name(null);
        set_status("การเชื่อมต่อจอหลุด กดเชื่อมต่อใหม่ได้เลย");
      });
      panel_ref.current = panel;
      set_device_name(panel.name);
      set_status("พร้อมส่งภาพทดสอบ");
    } catch (error) {
      if (!controller.signal.aborted) {
        set_status(error instanceof DOMException && error.name === "NotFoundError" && /cancel/i.test(error.message)
          ? "ยกเลิกการเลือกจอ"
          : `เชื่อมต่อไม่สำเร็จ: ${error_message(error)}`);
      }
    } finally {
      set_busy(false);
    }
  }

  async function send_test_frame() {
    const panel = panel_ref.current;
    const canvas = canvas_ref.current;
    if (!panel || !canvas) return;
    set_busy(true);
    set_status("กำลังส่ง PNG และรอการตอบรับจากจอ…");
    set_preview("canvas");
    try {
      draw_test_frame(canvas);
      const png = await canvas_png(canvas);
      const started_at = performance.now();
      await panel.send_image(png, "PNG");
      const elapsed = Math.round(performance.now() - started_at);
      set_status(`จอตอบรับ PNG แล้ว (${png.length} ไบต์ / ${elapsed} ms) ตรวจว่าเลข 23 ขึ้นชิดซ้าย`);
    } catch (error) {
      set_status(`ส่งภาพไม่สำเร็จ: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function send_animation() {
    const panel = panel_ref.current;
    const canvas = canvas_ref.current;
    const signal = controller_ref.current?.signal;
    if (!panel || !canvas) return;

    const frame_count = glyphs.length * animation_rounds;
    let acknowledged = 0;
    set_busy(true);
    set_status("กำลังเตรียมเฟรมแอนิเมชัน…");
    set_preview("canvas");
    try {
      const buffer = document.createElement("canvas");
      buffer.width = canvas.width;
      buffer.height = canvas.height;
      const frames = [];
      for (let index = 0; index < glyphs.length; index++) {
        draw_test_frame(buffer, index);
        frames.push(await canvas_png(buffer));
        signal?.throwIfAborted();
      }

      set_status(`กำลังส่งแอนิเมชัน 0/${frame_count} เฟรม…`);
      const started_at = performance.now();
      for (let frame = 0; frame < frame_count; frame++) {
        signal?.throwIfAborted();
        const index = frame % frames.length;
        await panel.send_image(frames[index], "PNG");
        acknowledged++;
        draw_test_frame(canvas, index);
        set_status(`จอตอบรับ ${acknowledged}/${frame_count} เฟรม`);
      }
      const elapsed = performance.now() - started_at;
      const fps = (frame_count * 1000 / elapsed).toFixed(1);
      set_status(`จอตอบรับครบ ${frame_count} เฟรม · ${(elapsed / 1000).toFixed(2)} วินาที · ${fps} FPS จาก ACK`);
    } catch (error) {
      set_status(`แอนิเมชันหยุดที่ ${acknowledged}/${frame_count} เฟรม: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function send_rainbow_gif() {
    const panel = panel_ref.current;
    const signal = controller_ref.current?.signal;
    if (!panel) return;

    set_busy(true);
    set_status("กำลังโหลด GIF ดาวหางสีรุ้ง…");
    try {
      const response = await fetch(rainbow_gif_url, { signal });
      if (!response.ok) throw new Error(`โหลดไฟล์ GIF ไม่สำเร็จ (${response.status})`);
      const gif = new Uint8Array(await response.arrayBuffer());
      signal?.throwIfAborted();
      set_status("กำลังส่ง GIF ทั้งไฟล์ผ่าน BLE รอจอตอบรับ…");
      const started_at = performance.now();
      await panel.send_image(gif, "GIF");
      const elapsed = (performance.now() - started_at) / 1000;
      set_preview("gif");
      set_status(`จอตอบรับ GIF แล้ว (${elapsed.toFixed(2)} วินาที) · ลองดูว่าดาวหางสีรุ้งวนลื่นบนจอจริงไหม`);
    } catch (error) {
      set_status(`ส่ง GIF ไม่สำเร็จ: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function upload_playlist() {
    const panel = panel_ref.current;
    const signal = controller_ref.current?.signal;
    if (!panel) return;

    let acknowledged = 0;
    set_busy(true);
    set_status(`กำลังตรวจไฟล์ Playlist ทั้ง ${playlist.length} ไฟล์ก่อนเขียนลงจอ…`);
    try {
      const clips = await Promise.all(playlist.map(async (item) => ({
        ...item,
        gif: await load_playlist_gif(item.file, `Slot ${item.slot}`, signal),
      })));

      set_preview("device");
      for (const clip of clips) {
        signal?.throwIfAborted();
        set_status(`กำลังอัปโหลด Slot ${clip.slot} (${clip.color}) · จอตอบรับแล้ว ${acknowledged}/${clips.length}`);
        await panel.send_image(clip.gif, "GIF", clip.slot);
        acknowledged++;
      }
      set_status(`จอตอบรับครบ ${playlist.length}/${playlist.length} ช่อง · กำลังเรียก Slot ${empty_loop_slot} ที่เว้นว่าง…`);
      await panel.show_slot(empty_loop_slot);
      set_status(`จอตอบรับครบ ${playlist.length}/${playlist.length} ช่องและรับคำสั่งเรียก Slot ${empty_loop_slot} แล้ว · ดูว่าจอวนจากน้ำเงินกลับแดงไหม`);
    } catch (error) {
      set_status(acknowledged === playlist.length
        ? `จอตอบรับไฟล์ครบทุกช่อง แต่เรียก Slot ${empty_loop_slot} ไม่สำเร็จ: ${error_message(error)}`
        : `อัปโหลดไม่ครบ (จอตอบรับ ${acknowledged}/${playlist.length} ช่อง): ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function test_slot_5_storage() {
    const panel = panel_ref.current;
    const signal = controller_ref.current?.signal;
    if (!panel) return;

    set_busy(true);
    set_status("กำลังส่ง GIF เลขสีน้ำเงินไป Slot 5 เท่านั้น…");
    try {
      const gif = await load_playlist_gif("count-blue.gif", "Slot 5", signal);
      signal?.throwIfAborted();
      await panel.send_image(gif, "GIF", 5);
      set_slot_input("5");
      set_preview("device");
      set_status("จอตอบรับไฟล์ Slot 5 แล้ว · ปิด–เปิดจอ เชื่อมใหม่ แล้วกดเรียก Slot 5 โดยไม่อัปโหลดซ้ำ");
    } catch (error) {
      set_status(`ส่งไฟล์ทดสอบไป Slot 5 ไม่สำเร็จ: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function play_direct(clip: (typeof playlist)[number]) {
    const panel = panel_ref.current;
    const signal = controller_ref.current?.signal;
    if (!panel) return;

    const label = `นับเลขสี${clip.color}`;
    set_busy(true);
    set_status(`กำลังส่ง GIF ${label} โดยไม่ใช้ Slot…`);
    try {
      const gif = await load_playlist_gif(clip.file, label, signal);
      signal?.throwIfAborted();
      const started_at = performance.now();
      await panel.send_image(gif, "GIF");
      const elapsed = Math.round(performance.now() - started_at);
      set_preview("device");
      set_status(`จอตอบรับ GIF ${label} แล้ว (${gif.length} ไบต์ / ${elapsed} ms) · ดูว่าภาพเปลี่ยนโดยไม่รอรอบเดิมไหม`);
    } catch (error) {
      set_status(`เล่น GIF ไม่สำเร็จ: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  async function recall_slot() {
    const panel = panel_ref.current;
    if (!panel || !valid_slot) return;

    set_busy(true);
    set_status(`กำลังเรียก Slot ${slot}…`);
    try {
      const started_at = performance.now();
      await panel.show_slot(slot);
      const elapsed = Math.round(performance.now() - started_at);
      set_preview("device");
      set_status(`จอตอบรับคำสั่งเรียก Slot ${slot} แล้ว (7 ไบต์ / ${elapsed} ms) · รอคอนเทนต์ปัจจุบันจบรอบแล้วดูที่จอจริง`);
    } catch (error) {
      set_status(`เรียก Slot ไม่สำเร็จ: ${error_message(error)}`);
    } finally {
      set_busy(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-zinc-950 px-4 py-8 text-zinc-100">
      <section className="w-full max-w-xl space-y-6 rounded-2xl border border-zinc-800 bg-zinc-900 p-5 sm:p-8">
        <header className="space-y-2">
          <p className="text-sm font-semibold tracking-wide text-red-400">RGB LED MATRIX · 96×16</p>
          <h1 className="text-2xl font-bold">ทดสอบส่งภาพขึ้นจอ</h1>
          <p className="text-sm text-zinc-300">เปิดผ่าน HTTPS ด้วย Chrome บน Android และให้แอป iPixel Color ตัดการเชื่อมต่อก่อน</p>
        </header>

        <figure className="space-y-2">
          <canvas ref={canvas_ref} width={96} height={16} className={`${preview === "canvas" ? "block" : "hidden"} h-auto w-full border border-zinc-700 bg-black [image-rendering:pixelated]`} aria-label="ตัวอย่างภาพบนจอ LED Matrix" role="img" />
          {preview === "gif" && <Image src={rainbow_gif_url} alt="ดาวหางสีรุ้งวิ่งวนทางซ้าย" width={96} height={16} unoptimized className="block h-auto w-full border border-zinc-700 bg-black [image-rendering:pixelated]" />}
          <figcaption className="text-sm text-zinc-400">{preview === "device" ? "ตรวจผลการเล่นที่จอจริง" : "ภาพตัวอย่างบนเว็บ · วางชิดซ้ายสำหรับจอทดลอง"}</figcaption>
        </figure>

        <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={busy || !!device_name} onClick={connect} className="min-h-12 rounded-lg bg-zinc-700 px-2 font-semibold enabled:hover:bg-zinc-600 disabled:opacity-50">เชื่อมต่อจอ</button>
          <button type="button" disabled={busy || !device_name} onClick={send_test_frame} className="min-h-12 rounded-lg bg-red-700 px-2 font-semibold enabled:hover:bg-red-600 disabled:opacity-50">ส่งภาพทดสอบ</button>
          <button type="button" disabled={busy || !device_name} onClick={send_animation} className="col-span-2 min-h-12 rounded-lg border border-red-500 px-2 font-semibold text-red-300 enabled:hover:bg-red-950 disabled:opacity-50">ทดสอบแอนิเมชัน</button>
          <button type="button" disabled={busy || !device_name} onClick={send_rainbow_gif} className="col-span-2 min-h-12 rounded-lg border border-cyan-500 px-2 font-semibold text-cyan-200 enabled:hover:bg-cyan-950 disabled:opacity-50">ทดสอบดาวหางสีรุ้ง (GIF)</button>
        </div>
        <section className="space-y-3 border-t border-zinc-700 pt-4" aria-labelledby="playlist-title">
          <h2 id="playlist-title" className="font-semibold">Playlist ทดสอบ · นับ 1–5</h2>
          <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
            {playlist.map((clip) => (
              <li key={clip.slot} className="rounded-lg border border-zinc-700 px-2 py-2 text-center">
                <span className="block text-zinc-300">Slot {clip.slot} · {clip.color}</span>
                <span className={`font-mono font-bold ${clip.style}`}>1 2 3 4 5</span>
              </li>
            ))}
          </ul>
          <button type="button" aria-describedby="playlist-warning" disabled={busy || !device_name} onClick={upload_playlist} className="min-h-12 w-full rounded-lg border border-violet-500 px-2 font-semibold text-violet-200 enabled:hover:bg-violet-950 disabled:opacity-50">อัปโหลด Playlist ลงจอ</button>
          <p id="playlist-warning" className="text-sm text-zinc-400">เขียนทับ Slot 1–5 แล้วเรียก Slot {empty_loop_slot} เพื่อกลับไปวนทั้งหมด · ต้องเว้นช่อง {empty_loop_slot} ให้ว่าง</p>
        </section>
        <div className="space-y-2 border-t border-zinc-700 pt-4">
          <label htmlFor="slot" className="block text-sm font-semibold">เลข Slot ที่มีคอนเทนต์อยู่แล้ว</label>
          <div className="flex gap-3">
            <input id="slot" type="number" min={1} max={255} step={1} value={slot_input} onChange={(event) => set_slot_input(event.target.value)} disabled={busy} className="w-24 rounded-lg border border-zinc-700 bg-zinc-950 px-3" />
            <button type="button" disabled={busy || !device_name || !valid_slot} onClick={recall_slot} className="min-h-12 flex-1 rounded-lg border border-amber-500 px-2 font-semibold text-amber-200 enabled:hover:bg-amber-950 disabled:opacity-50">เรียก Slot</button>
          </div>
          <p className="text-sm text-zinc-400">เรียก Slot ส่งแค่เลขช่องและอาจต้องรอจบรอบ</p>
          <button type="button" aria-describedby="slot-storage-warning" disabled={busy || !device_name} onClick={test_slot_5_storage} className="min-h-12 w-full rounded-lg border border-blue-500 px-2 font-semibold text-blue-200 enabled:hover:bg-blue-950 disabled:opacity-50">ทดสอบบันทึก Slot 5 (เลขสีน้ำเงิน)</button>
          <p id="slot-storage-warning" className="text-sm text-zinc-400">เขียนเฉพาะ Slot 5 ไม่แตะ 1–4 · ใช้ทดสอบว่าคอนเทนต์อยู่หลังปิด–เปิดจอไหม</p>
          <button type="button" disabled={busy || !device_name || !selected_clip} onClick={() => selected_clip && play_direct(selected_clip)} className="min-h-12 w-full rounded-lg border border-teal-500 px-2 font-semibold text-teal-200 enabled:hover:bg-teal-950 disabled:opacity-50">เล่นสีนี้ทันที (ส่ง GIF โดยไม่บันทึก)</button>
        </div>
        <p role="status" className="text-sm text-zinc-300">{device_name && <strong>{device_name} · </strong>}{status}</p>
      </section>
    </main>
  );
}
