import { useEffect, useMemo, useState } from "react";
import { Icon, Screen } from "./controls";
import { message, seconds, type ModeProps } from "./panel_data";
import { is_change, type Item } from "./room_types";

type AiStatus = "pending" | "processing" | "done" | "error";

type AiJob = {
  id: string;
  prompt: string;
  animated: boolean;
  duration_s: number;
  width: 48 | 96;
  status: AiStatus;
  created_at: number;
  asset_id?: string;
  error?: string;
};

const sample_prompts = [
  "แมวส้มกระโดดจับผีเสื้อ",
  "แก้วกาแฟควันลอยหัวใจชมพู",
  "ยานอวกาศยิงเลเซอร์สีรุ้ง",
  "ปลาคาร์ฟว่ายน้ำในบ่อบัว",
];

const status_label: Record<AiStatus, string> = {
  pending: "รอคิว",
  processing: "กำลังสร้าง…",
  done: "เสร็จแล้ว",
  error: "ไม่สำเร็จ",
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
      const dur = typeof body.duration_s === "number" && body.duration_s >= 1 && body.duration_s <= 15
        ? body.duration_s : 3;
      return [{
        id: item_key,
        prompt,
        animated: body.animated !== false,
        duration_s: dur,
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
  const [animated, set_animated] = useState(true);
  const [duration_s, set_duration_s] = useState(3);
  const [busy, set_busy] = useState(false);

  const jobs = useMemo(() => read_jobs(items), [items]);
  const has_active = jobs.some(j => j.status === "pending" || j.status === "processing");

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
    if (clean.length > 300) return notice("พิมพ์ไม่เกิน 300 ตัวอักษร");
    const dur = Math.max(1, Math.min(15, Math.round(duration_s || 3)));
    set_busy(true);
    try {
      const item_key = `ai-job-${crypto.randomUUID()}`;
      const change = {
        kind: "content",
        item_key,
        body: {
          prompt: clean,
          name: clean.slice(0, 28),
          animated,
          duration_s: dur,
          width,
          status: "pending",
          created_at: Date.now(),
        },
      } as const;
      if (!is_change(change)) throw new Error("ข้อความไม่ถูกต้อง");
      await save(change);
      set_prompt("");
      notice("ส่งคำสั่งแล้ว");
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
      notice("ส่งขึ้นป้ายแล้ว");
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
        <textarea
          aria-label="Prompt"
          rows={3}
          maxLength={300}
          disabled={busy}
          placeholder="พิมพ์ภาพที่อยากให้สร้าง..."
          value={prompt}
          onChange={e => set_prompt(e.target.value)}
        />
        <div className="row wrap" style={{ gap: 6 }}>
          {sample_prompts.map(sample => (
            <button key={sample} className="chip" disabled={busy} onClick={() => set_prompt(sample)}>
              {sample}
            </button>
          ))}
        </div>
        <div className="row" role="group" aria-label="รูปแบบ">
          <button className={`chip grow${animated ? " active" : ""}`} disabled={busy} onClick={() => set_animated(true)}>
            เคลื่อนไหว
          </button>
          <button className={`chip grow${!animated ? " active" : ""}`} disabled={busy} onClick={() => set_animated(false)}>
            ภาพนิ่ง
          </button>
          {animated && (
            <label className="row" style={{ gap: 6 }}>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={15}
                style={{ width: 64 }}
                aria-label="เวลาต่อรอบ (วินาที)"
                disabled={busy}
                value={duration_s || ""}
                onChange={e => set_duration_s(Number(e.target.value))}
              />
              <small className="muted">วิ/รอบ</small>
            </label>
          )}
        </div>
        <button className="primary" disabled={busy || !prompt.trim()} onClick={submit}>
          <Icon name="ai" /> {busy ? "กำลังส่ง…" : "สร้าง"}
        </button>
      </div>

      {!!jobs.length && (
        <div className="stack">
          <div className="row">
            <strong className="grow">รายการ · {jobs.length}</strong>
            <button className="icon" aria-label="รีเฟรชสถานะ" disabled={busy} onClick={() => void sync().catch(() => {})}>
              <Icon name="sync" size={18} />
            </button>
          </div>
          {jobs.map(job => {
            const asset = job.asset_id ? assets.find(a => a.id === job.asset_id) : undefined;
            return (
              <div key={job.id} className="card stack" style={{ gap: 10 }}>
                <div className="row">
                  <strong className="grow truncate">{job.prompt}</strong>
                  <span className={`chip${job.status === "done" ? " active" : ""}`}>
                    {status_label[job.status]}
                  </span>
                  <button className="icon" aria-label="ลบ" disabled={busy} onClick={() => remove_job(job.id)}>
                    <Icon name="close" size={18} />
                  </button>
                </div>
                {job.error && <small className="danger">{job.error}</small>}
                {asset && (
                  <>
                    <div onClick={() => preview(asset)} style={{ cursor: "pointer" }}>
                      <Screen clip={asset} small />
                    </div>
                    <div className="row">
                      <small className="muted grow">{asset.animated ? seconds(asset.ms) : "ภาพนิ่ง"}</small>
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
      )}
    </div>
  );
}
