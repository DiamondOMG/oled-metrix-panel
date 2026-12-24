"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { connect_panel } from "./ipixel_ble";

const glyphs = [
  ["010", "110", "010", "010", "111"],
  ["111", "001", "111", "100", "111"],
  ["111", "001", "111", "001", "111"],
  ["101", "101", "111", "001", "001"],
];
const animation_rounds = 3;
const rainbow_gif_url = "/rainbow-comet.gif";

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

function error_message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export default function Home() {
  const canvas_ref = useRef<HTMLCanvasElement>(null);
  const controller_ref = useRef<AbortController | null>(null);
  const panel_ref = useRef<Awaited<ReturnType<typeof connect_panel>> | null>(null);
  const [device_name, set_device_name] = useState<string | null>(null);
  const [busy, set_busy] = useState(false);
  const [show_gif, set_show_gif] = useState(false);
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
    set_show_gif(false);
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
    set_show_gif(false);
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
      set_show_gif(true);
      set_status(`จอตอบรับ GIF แล้ว (${elapsed.toFixed(2)} วินาที) · ลองดูว่าดาวหางสีรุ้งวนลื่นบนจอจริงไหม`);
    } catch (error) {
      set_status(`ส่ง GIF ไม่สำเร็จ: ${error_message(error)}`);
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
          <canvas ref={canvas_ref} width={96} height={16} className={`${show_gif ? "hidden" : "block"} h-auto w-full border border-zinc-700 bg-black [image-rendering:pixelated]`} aria-label="ตัวอย่างภาพบนจอ LED Matrix" role="img" />
          {show_gif && <Image src={rainbow_gif_url} alt="ดาวหางสีรุ้งวิ่งวนทางซ้าย" width={96} height={16} unoptimized className="block h-auto w-full border border-zinc-700 bg-black [image-rendering:pixelated]" />}
          <figcaption className="text-sm text-zinc-400">ภาพตัวอย่างบนเว็บ · วางชิดซ้ายสำหรับจอทดลอง</figcaption>
        </figure>

        <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={busy || !!device_name} onClick={connect} className="min-h-12 rounded-lg bg-zinc-700 px-2 font-semibold enabled:hover:bg-zinc-600 disabled:opacity-50">เชื่อมต่อจอ</button>
          <button type="button" disabled={busy || !device_name} onClick={send_test_frame} className="min-h-12 rounded-lg bg-red-700 px-2 font-semibold enabled:hover:bg-red-600 disabled:opacity-50">ส่งภาพทดสอบ</button>
          <button type="button" disabled={busy || !device_name} onClick={send_animation} className="col-span-2 min-h-12 rounded-lg border border-red-500 px-2 font-semibold text-red-300 enabled:hover:bg-red-950 disabled:opacity-50">ทดสอบแอนิเมชัน</button>
                    <button type="button" disabled={busy || !device_name} onClick={send_rainbow_gif} className="col-span-2 min-h-12 rounded-lg border border-cyan-500 px-2 font-semibold text-cyan-200 enabled:hover:bg-cyan-950 disabled:opacity-50">ทดสอบดาวหางสีรุ้ง (GIF)</button>
        </div>
        <p role="status" className="text-sm text-zinc-300">{device_name && <strong>{device_name} · </strong>}{status}</p>
      </section>
    </main>
  );
}
