import { useEffect, useRef, useState, useCallback } from "react";
import { connect_panel } from "./ipixel_ble";
import { Icon, Screen, Sheet } from "./controls";
import { clip_bytes, type Clip } from "./media";
import { find_slot, message, seconds, slots, type DeviceClip, type ModeProps } from "./panel_data";
import type { Item } from "./room_types";

type Panel = Awaited<ReturnType<typeof connect_panel>>;
export type Plan = { name: string; clips: DeviceClip[]; orders: boolean };
export function useDevice(notice: ModeProps["notice"]) {
  const controller = useRef<AbortController | null>(null);
  const device = useRef<Panel | null>(null);
  const [name, set_name] = useState("");
  const [connecting, set_connecting] = useState(false);
  useEffect(() => () => controller.current?.abort(), []);

  async function toggle(report: (text: string) => void = notice) {
    if (device.current) {
      controller.current?.abort();
      device.current = null;
      set_name("");
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    set_connecting(true);
    try {
      const panel = await connect_panel(abort.signal, () => {
        device.current = null;
        set_name("");
        notice("จอหลุด · เชื่อมต่ออีกครั้ง");
      });
      device.current = panel;
      set_name(panel.name);
    } catch (error) {
      if (!abort.signal.aborted && !(error instanceof DOMException && error.name === "NotFoundError")) report(message(error));
    } finally { set_connecting(false); }
  }
  const send = useCallback(async (clip: Clip) => {
    const panel = device.current;
    if (!panel) throw new Error("เชื่อมต่อจอก่อน");
    await panel.send_image(await clip_bytes(clip), clip.animated ? "GIF" : "PNG");
  }, []);
  const show = useCallback(async (slot: number) => {
    if (!device.current) throw new Error("เชื่อมต่อจอก่อน");
    await device.current.show_slot(slot);
  }, []);
  const write = useCallback(async (bytes: Uint8Array, slot: number) => {
    if (!device.current || !slots.includes(slot)) throw new Error("ตรวจสอบจอและช่องอีกครั้ง");
    await device.current.send_image(bytes, "GIF", slot);
  }, []);
  return { name, connecting, toggle, send, show, write };
}

export async function fingerprint(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function slot_name(items: Item[], slot: number) {
  const body = find_slot(items, slot);
  if (!body || typeof body.name !== "string") return "ไม่ทราบ";
  return body.uncertain ? `? ${body.name}` : body.name;
}

export function Install({ plan, device, items, save, close, notice }: {
  plan: Plan; device: ReturnType<typeof useDevice>; items: Item[]; save: ModeProps["save"];
  close: () => void; notice: ModeProps["notice"];
}) {
  const [files, set_files] = useState<{ bytes: Uint8Array; hash: string }[]>([]);
  const [progress, set_progress] = useState(0);
  const [error, set_error] = useState("");
  const busy = progress > 0;
  useEffect(() => {
    let active = true;
    async function prepare() {
      if (!plan.clips.length || plan.clips.length > 5) throw new Error("เลือก 1–5 ช่อง");
      const ready = await Promise.all(plan.clips.map(async ({ clip }) => {
        if (!clip.animated) throw new Error("ต้องแปลงเป็น GIF ก่อนบันทึก");
        const bytes = await clip_bytes(clip);
        return { bytes, hash: await fingerprint(bytes) };
      }));
      if (active) set_files(ready);
    }
    prepare().catch(e => { if (active) set_error(message(e)); });
    return () => { active = false; };
  }, [plan]);

  async function upload() {
    if (busy || !device.name || !files.length) return;
    set_error("");
    const batch = crypto.randomUUID();
    let acknowledged = 0;
    try {
      for (const [i, file] of files.entries()) {
        const slot = i + 1;
        set_progress(slot);
        const { name, clip } = plan.clips[i];
        const body = { name, list: plan.name, orders: plan.orders, hash: file.hash, ms: clip.ms, batch, time: Date.now() };
        const key = { kind: "slot", item_key: String(slot) } as const;
        // A power loss between writing and receiving ACK must not look like a confirmed slot.
        await save({ ...key, body: { ...body, uncertain: true } });
        await device.write(file.bytes, slot);
        acknowledged++;
        await save({ ...key, body });
      }
      await device.show(plan.orders ? 1 : 6);
      notice(plan.orders ? "ส่งครบแล้ว · เรียกชุดหลัก" : "ส่งครบแล้ว · เรียกวนทุกช่อง");
      close();
    } catch (e) {
      set_error(`จอตอบรับ ${acknowledged}/${files.length} ช่อง · ${message(e)}`);
    } finally { set_progress(0); }
  }
  return <Sheet title="ตรวจสอบก่อนทับ" close={close} busy={busy || device.connecting}>
    <strong className="truncate">{plan.name}</strong>
    {plan.clips.map(({ name, clip }, i) => <div key={i} className="stack target">
      <div className="row">
        <span className={progress === i+1 ? "chip active" : "chip"}>{i+1}</span>
        <small className="muted truncate">{slot_name(items, i+1)}</small><Icon name="next" size={15} />
        <strong className="grow truncate">{name}</strong>
      </div>
      <Screen clip={clip} small />
      <small className="muted">{seconds(clip.ms)} · {files[i]?.bytes.length ?? "…"} B</small>
    </div>)}
    {plan.clips.length < 5 && <small className="warning">ช่องที่เหลือไม่ถูกลบ{!plan.orders && " และอาจเล่นด้วยเมื่อวนทั้งหมด"}</small>}
    <small className="muted">ข้อมูลเดิมอิงจากการส่งผ่านเว็บ · เว้นช่อง 6 ว่าง</small>
    {error && <p className="danger" role="alert">{error}</p>}
    {device.name ? <button className="primary" disabled={busy || !files.length} onClick={upload}>
      <Icon name="upload" />{busy ? `กำลังส่ง ${progress}/${files.length}` : `เขียนทับ ${files.length} ช่อง`}
    </button> : <button className="primary" disabled={busy || device.connecting} onClick={() => device.toggle(set_error)}><Icon name="bluetooth" />เชื่อมต่อจอ</button>}
  </Sheet>;
}

export function Slots({ items, notice, connected, show, lock }: ModeProps) {
  const [busy, set_busy] = useState(false);
  async function call(slot: number) {
    lock(true); set_busy(true);
    try {
      await show(slot);
      notice(slot === 6 ? "ส่งคำสั่งวนทุกช่องแล้ว" : `ส่งคำสั่งเรียกช่อง ${slot} แล้ว`);
    } catch (e) { notice(message(e)); }
    finally { set_busy(false); lock(false); }
  }
  return <div className="stack">
    <small className="muted">รายการล่าสุดที่ส่งจากห้องนี้ · ไม่ใช่การอ่านจากจอ</small>
    {slots.map(slot => {
      const body = find_slot(items, slot);
      return <button className="row card" key={slot} onClick={() => call(slot)} disabled={busy || !connected}>
        <span className="chip">{slot}</span>
        <span className="grow truncate"><strong>{slot_name(items, slot)}</strong>
          <small className="muted truncate">{typeof body?.list === "string" ? body.list : "ไม่มีประวัติ"}
            {typeof body?.ms === "number" && ` · ${seconds(body.ms)}`}{body?.uncertain ? " · ยังไม่ยืนยัน" : ""}</small>
        </span><Icon name="play" />
      </button>;
    })}
    <button className="primary" disabled={!connected || busy} onClick={() => call(6)}><Icon name="sync" />วนทุกช่อง</button>
  </div>;
}
