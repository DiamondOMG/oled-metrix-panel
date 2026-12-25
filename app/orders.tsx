import { useEffect, useState } from "react";
import { Icon, Screen, Sheet } from "./controls";
import { build_part, demo, find_slot, message, resolve_entries, type ModeProps } from "./panel_data";
import { clip_bytes, compile_clip, type Clip } from "./media";
import { fingerprint } from "./device";
import { is_record, type Item } from "./room_types";

const icons = ["orders", "clock", "bell", "heart", "star", "check"] as const;
type Button = { id: string; name: string; icon: typeof icons[number]; back: boolean; seconds: number };
type Config = { base: string; buttons: Button[] };
const cafe = { id: "cafe", name: "ร้านกาแฟ", entries: [{ id: "coffee", amount: 2 }, { id: "open", amount: 2 }] };
const initial: Config = { base: cafe.id, buttons: [
  { id: "brew", name: "กำลังชง", icon: "orders", back: false, seconds: 3 },
  { id: "ready", name: "ได้แล้วจ้า", icon: "bell", back: true, seconds: 4 },
  { id: "thanks", name: "ขอบคุณ", icon: "heart", back: true, seconds: 3 },
] };
function read_config(items: Item[]): Config {
  const data = items.find(i => i.kind === "orders" && i.item_key === "main")?.body;
  if (typeof data?.base !== "string" || !Array.isArray(data.buttons) || data.buttons.length > 4) return initial;
  const buttons = data.buttons.filter((b): b is Button => is_record(b) && typeof b.id === "string" &&
    typeof b.name === "string" && icons.some(icon => icon === b.icon) && typeof b.back === "boolean" &&
    typeof b.seconds === "number" && b.seconds >= 1 && b.seconds <= 60);
  return { base: data.base, buttons };
}

export function Orders({ assets, items, lists, save, send, show, connected, notice, install, preview, lock }: ModeProps) {
  const config = read_config(items);
  const choices = [cafe, demo, ...lists];
  const base = choices.find(p => p.id === config.base);
  const [editing, set_editing] = useState<{ index: number; button: Button }>();
  const [setup, set_setup] = useState(false);
  const [busy, set_busy] = useState(false);
  const [active, set_active] = useState(-1);
  const [problem, set_problem] = useState("");
  const [timer, set_timer] = useState<number>();
  useEffect(() => () => window.clearTimeout(timer), [timer]);

  async function store(next: Config) {
    set_problem("");
    set_busy(true);
    try {
      await save({ kind: "orders", item_key: "main", body: next });
      set_editing(undefined);
      set_active(-1);
    } catch (e) { set_problem(message(e)); }
    finally { set_busy(false); }
  }
  async function main_clip() {
    if (!base) throw new Error("เลือกชุดหลักก่อน");
    const parts = resolve_entries(base.entries, assets);
    return parts.length === 1 ? build_part(parts[0].clip, parts[0].amount) : compile_clip(parts);
  }
  function action(index: number) {
    const button = config.buttons[index];
    const asset = assets.find(a => a.id === button.id);
    if (!asset) throw new Error("เลือกสื่อสำหรับปุ่มนี้ใหม่");
    return build_part(asset, asset.animated ? 1 : button.seconds);
  }
  async function prepare() {
    if (!base) return;
    set_busy(true); lock(true);
    try {
      const clips = [{ name: base.name, clip: await main_clip() }];
      for (const [i, button] of config.buttons.entries()) clips.push({ name: button.name, clip: await action(i) });
      install(`ออเดอร์ · ${base.name}`, clips, true);
    } catch (e) { notice(message(e)); }
    finally { set_busy(false); lock(false); }
  }
  async function verify(slot: number, clip: Clip) {
    const record = find_slot(items, slot);
    if (!record?.orders || record.uncertain || record.hash !== await fingerprint(await clip_bytes(clip))) {
      throw new Error("ชุดบนจอไม่ตรงกับปุ่ม · ติดตั้งออเดอร์ก่อน");
    }
  }
  async function play(index: number) {
    window.clearTimeout(timer); set_timer(undefined);
    set_busy(true); lock(true);
    try {
      const button = config.buttons[index];
      const clip = button ? await action(index) : await main_clip();
      preview(clip);
      if (connected) {
        const slot = index + 2;
        await verify(slot, clip);
        if (button?.back) {
          await verify(1, await main_clip());
          // Temporary display avoids queueing two slot changes before the first one takes effect.
          await send(clip);
        } else await show(slot);
      }
      set_active(index);
      if (button?.back) set_timer(window.setTimeout(() => void play(-1), clip.ms));
    } catch (e) { notice(message(e)); }
    finally { set_busy(false); lock(false); }
  }
  function edit(index: number) {
    set_problem("");
    set_editing({ index, button: config.buttons[index] ?? { name: "", id: assets[0]?.id ?? "", icon: "star", back: false, seconds: 3 } });
  }
  const button = editing?.button;
  const selected = assets.find(a => a.id === button?.id);
  function patch(value: Partial<Button>) {
    if (editing) set_editing({ ...editing, button: { ...editing.button, ...value } });
  }
  return <div className="stack">
    <div className="row">
      <strong className="grow truncate">{base?.name || "เลือกชุดหลัก"}</strong>
      <button className="secondary" disabled={busy || timer !== undefined} onClick={() => set_setup(!setup)}><Icon name={setup ? "check" : "edit"} size={18} />{setup ? "เสร็จ" : "จัดปุ่ม"}</button>
    </div>
    {setup && <label>เพลย์ลิสต์หลัก<select disabled={busy} value={config.base} onChange={e => store({ ...config, base: e.target.value })}>
      {!base && <option disabled value={config.base}>ไม่พบชุดเดิม</option>}
      {choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>}
    <div className="tiles">
      {config.buttons.map((b,i) => <button key={i} disabled={busy} className={`card stack action ${active === i && !setup ? "selected" : ""}`} onClick={() => setup ? edit(i) : play(i)}>
        <Icon name={setup ? "edit" : b.icon} size={29} /><strong className="truncate">{b.name}</strong><small>{b.back ? "กลับชุดหลัก" : "ค้าง"}</small>
      </button>)}
      {setup && config.buttons.length < 4 && <button className="card stack action" disabled={busy} onClick={() => edit(config.buttons.length)}><Icon name="plus" />เพิ่มปุ่ม</button>}
    </div>
    {!setup && <button className="secondary" disabled={busy || !base} onClick={() => play(-1)}><Icon name="home" />กลับชุดหลัก</button>}
    <button className="primary" disabled={busy || timer !== undefined || !base} onClick={prepare}><Icon name="upload" />ติดตั้งออเดอร์</button>
    <small className="muted">{connected ? "กลับอัตโนมัติ (ทดลอง) · เปิดหน้านี้ไว้" : "ยังไม่เชื่อมต่อ · ลองกดดูตัวอย่างได้"}</small>
    {!editing && problem && <small className="danger">{problem}</small>}
    {editing && button && <Sheet title="ตั้งค่าปุ่ม" busy={busy} close={() => set_editing(undefined)}>
      <input aria-label="ชื่อปุ่ม" placeholder="ชื่อปุ่ม" value={button.name} maxLength={32} onChange={e => patch({ name: e.target.value })} />
      <div className="row wrap">{icons.map(icon => <button key={icon} aria-label={icon} className={`icon ${icon === button.icon ? "selected" : ""}`} onClick={() => patch({ icon })}><Icon name={icon} /></button>)}</div>
      <select aria-label="สื่อของปุ่ม" value={button.id} onChange={e => patch({ id: e.target.value })}>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <Screen clip={selected} small />
      {!selected?.animated && <label>เวลา (วินาที)<input type="number" min={1} max={60} value={button.seconds || ""} onChange={e => patch({ seconds: Number(e.target.value) })} /></label>}
      <label className="row"><input type="checkbox" checked={button.back} onChange={e => patch({ back: e.target.checked })} />กลับชุดหลักหลังจบ</label>
      {problem && <span className="danger">{problem}</span>}
      <button className="primary" disabled={busy || !selected || !button.name.trim() || button.seconds < 1 || button.seconds > 60} onClick={() => {
        const buttons = [...config.buttons]; buttons[editing.index] = { ...button, name: button.name.trim() };
        void store({ ...config, buttons });
      }}>บันทึก</button>
      {editing.index < config.buttons.length && <button className="danger" disabled={busy} onClick={() => store({ ...config, buttons: config.buttons.filter((_,i) => i !== editing.index) })}>ลบปุ่ม</button>}
    </Sheet>}
  </div>;
}
