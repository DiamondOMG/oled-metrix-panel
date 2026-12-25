import { useEffect, useMemo, useState } from "react";
import { Icon, Screen } from "./controls";
import { message, seconds, type ModeProps } from "./panel_data";
import { is_change, type Item } from "./room_types";

type AiStatus = "pending" | "processing" | "done" | "error";

type AiJob = {
  id: string;
  prompt: string;
  name: string;
  animated: boolean;
  width: 48 | 96;
  status: AiStatus;
  created_at: number;
  asset_id?: string;
  error?: string;
};

const sample_prompts = [
  "แมวส้มกระโดดจับผีเสื้อสีฟ้า",
  "แก้วกาแฟร้อนมีควันลอยและหัวใจสีชมพู",
  "ยานอวกาศยิงเลเซอร์ผ่านดาวตกสีรุ้ง",
  "ปลาคาร์ฟว่ายน้ำในบ่อดอกบัว",
];

const status_label: Record<AiStatus, string> = {
  pending: "รอคิว Company OS",
  processing: "กำลังสร้าง GIF…",
  done: "เสร็จแล้ว (อยู่ในคลังของฉัน)",
  error: "สร้างไม่สำเร็จ",
};

function read_jobs(items: Item[]): AiJob[] {
  return items
    .flatMap(({ kind, item_key, body }) => {
      if (kind !== "content" || !item_key.startsWith("ai-job-")) return [];
      const prompt = typeof body.prompt === "string" ? body.prompt : "";
      if (!prompt) return [];
      const raw_status = body.status;
      const status: AiStatus =
        raw_status === "processing" || raw_status === "done" || raw_status === "error"
          ? raw_status
          : "pending";
      return [{
        id: item_key,
        prompt,
        name: typeof body.name === "string" && body.name.trim() ? body.name : prompt.slice(0, 24),
        animated: body.animated !== false,
        width: body.width === 48 ? 48 : 96,
        status,
        created_at: typeof body.created_at === "number" ? body.created_at : 0,
        asset_id: typeof body.asset_id === "string" ? body.asset_id : undefined,
        error: typeof body.error === "string" ? body.error : undefined,
      } satisfies AiJob];
    })
    .sort((a, b) => b.created_at - a.created_at);
}

export function AiStudio({ items, assets, width, connected, save, sync, preview, send, notice, lock }: ModeProps) {
  const [prompt, set_prompt] = useState("");
  const [name, set_name] = useState("");
  const [animated, set_animated] = useState(true);
  const [busy, set_busy] = useState(false);

  const jobs = useMemo(() => read_jobs(items), [items]);
  const has_active = jobs.some(j => j.status === "pending" || j.status === "processing");

  // Auto-poll Supabase every 5s while Company OS worker is generating.
  useEffect(() => {
    if (!has_active) return;
    const id = window.setInterval(() => {
      if (!document.hidden && navigator.onLine) void sync().catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [has_active, sync]);

  async function submit() {
    const clean = prompt.trim();
    if (!clean || busy) return;
    if (clean.length > 300) return notice("พิมพ์คำสั่งไม่เกิน 300 ตัวอักษร");
    set_busy(true);
    try {
      const item_key = `ai-job-${crypto.randomUUID()}`;
      const title = (name.trim() || clean).slice(0, 32);
      const change = {
        kind: "content",
        item_key,
        body: {
          prompt: clean,
          name: title,
          animated,
          width,
          status: "pending",
          created_at: Date.now(),
        },
      } as const;
      if (!is_change(change)) throw new Error("ข้อความไม่ถูกต้อง (ห้ามใส่ลิงก์ URL)");
      await save(change);
      set_prompt("");
      set_name("");
      notice("ส่งคำสั่งเข้าคิว Company OS แล้ว");
    } catch (e) {
      notice(message(e));
    } finally {
      set_busy(false);
    }
  }

  async function remove_job(id: string) {
    if (busy) return;
    set_busy(true);
    try {
      await save({ kind: "content", item_key: id, body: null });
    } catch (e) {
      notice(message(e));
    } finally {
      set_busy(false);
    }
  }

  async function send_asset(asset_id: string) {
    const asset = assets.find(a => a.id === asset_id);
    if (!asset || !connected || busy) return;
    set_busy(true);
    lock(true);
    try {
      preview(asset);
      await send(asset);
      notice("ส่งขึ้นป้ายชั่วคราวแล้ว");
    } catch (e) {
      notice(message(e));
    } finally {
      set_busy(false);
      lock(false);
    }
  }

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row">
          <Icon name="ai" />
          <strong className="grow">สั่ง AI บน Company OS สร้างภาพ 96×16</strong>
        </div>
        <textarea
          aria-label="คำสั่งให้ AI สร้างภาพ"
          rows={3}
          maxLength={300}
          disabled={busy}
          placeholder="เช่น แมวส้มกระโดดจับผีเสื้อสีฟ้า, ไฟนีออนร้านกาแฟกะพริบ"
          value={prompt}
          onChange={e => set_prompt(e.target.value)}
        />
        <div className="row wrap" style={{ gap: 6 }}>
          {sample_prompts.map(sample => (
            <button key={sample} className="chip" disabled={busy} onClick={() => set_prompt(sample)}>
              {sample.slice(0, 18)}…
            </button>
          ))}
        </div>
        <div className="row" role="group" aria-label="ประเภทสื่อ">
          <button className={`chip grow${animated ? " active" : ""}`} disabled={busy} onClick={() => set_animated(true)}>
            ภาพเคลื่อนไหว (GIF)
          </button>
          <button className={`chip grow${!animated ? " active" : ""}`} disabled={busy} onClick={() => set_animated(false)}>
            ภาพนิ่ง (PNG)
          </button>
        </div>
        <input
          aria-label="ชื่อในคลัง (ไม่บังคับ)"
          placeholder="ชื่อในคลัง (ไม่บังคับ)"
          maxLength={32}
          disabled={busy}
          value={name}
          onChange={e => set_name(e.target.value)}
        />
        <button className="primary" disabled={busy || !prompt.trim()} onClick={submit}>
          <Icon name="ai" /> {busy ? "กำลังส่งเข้าคิว…" : `ส่งให้ Company OS สร้าง (${width} px)`}
        </button>
        <small className="muted">
          เว็บส่งคำสั่งเข้า Supabase · Worker บนเครื่อง Company OS จะสร้าง GIF ≤ 12 KiB แล้วอัปกลับคลัง “ของฉัน” อัตโนมัติ
        </small>
      </div>

      <div className="row">
        <strong className="grow">คิวงาน AI · {jobs.length}</strong>
        <button className="secondary" disabled={busy} onClick={() => sync().then(() => notice("เช็กสถานะล่าสุดแล้ว")).catch(e => notice(message(e)))}>
          <Icon name="sync" size={18} /> เช็กสถานะ
        </button>
      </div>

      {!jobs.length && <p className="muted">ยังไม่มีคิวงาน AI ลองพิมพ์คำสั่งด้านบนได้เลย</p>}

      {jobs.map(job => {
        const asset = job.asset_id ? assets.find(a => a.id === job.asset_id) : undefined;
        return (
          <div key={job.id} className="card stack" style={{ gap: 10 }}>
            <div className="row">
              <strong className="grow truncate">{job.name}</strong>
              <span className={`chip${job.status === "done" ? " active" : ""}`}>
                {status_label[job.status]}
              </span>
              <button className="icon" aria-label="ลบประวัติงาน" disabled={busy} onClick={() => remove_job(job.id)}>
                <Icon name="close" size={18} />
              </button>
            </div>
            <small className="muted">{job.prompt}</small>
            {job.error && <small className="danger">{job.error}</small>}
            {asset && (
              <>
                <div onClick={() => preview(asset)} style={{ cursor: "pointer" }}>
                  <Screen clip={asset} small />
                </div>
                <div className="row">
                  <small className="muted grow">{asset.animated ? `GIF · ${seconds(asset.ms)}` : "ภาพนิ่ง"}</small>
                  <button className="secondary" disabled={busy} onClick={() => preview(asset)}>ดูตัวอย่าง</button>
                  <button className="primary" disabled={busy || !connected} onClick={() => send_asset(asset.id)}>
                    <Icon name="send" size={18} /> ส่งขึ้นป้าย
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
