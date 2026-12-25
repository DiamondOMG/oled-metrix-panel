import { useState } from "react";
import { Icon, Screen, Sheet } from "./controls";
import { build_part, demo, message, resolve_entries, type DeviceClip, type ModeProps } from "./panel_data";
import { is_record, type Item } from "./room_types";

const icons = ["orders", "clock", "bell", "heart", "star", "check"] as const;
type Button = { id: string; name: string; icon: typeof icons[number] };
type Config = { base: string; buttons: Button[] };
const cafe = { id: "cafe", name: "ร้านกาแฟ", entries: [{ id: "coffee", amount: 2 }, { id: "open", amount: 2 }] };
const initial: Config = {
  base: cafe.id,
  buttons: [
    { id: "brew", name: "กำลังชง", icon: "orders" },
    { id: "ready", name: "ได้แล้วจ้า", icon: "bell" },
    { id: "thanks", name: "ขอบคุณ", icon: "heart" },
  ],
};

function read_config(items: Item[]): Config {
  const data = items.find(i => i.kind === "orders" && i.item_key === "main")?.body;
  if (typeof data?.base !== "string" || !Array.isArray(data.buttons)) return initial;
  const buttons = data.buttons.filter((b): b is Button =>
    is_record(b) && typeof b.id === "string" && typeof b.name === "string" && icons.some(icon => icon === b.icon));
  return { base: data.base, buttons };
}

export function Orders({ assets, items, lists, save, replace_slots, connected, notice, preview, lock }: ModeProps) {
  const config = read_config(items);
  const choices = [cafe, demo, ...lists];
  const base = choices.find(p => p.id === config.base);
  const [editing, set_editing] = useState<{ index: number; button: Button }>();
  const [setup, set_setup] = useState(false);
  const [busy, set_busy] = useState(false);
  const [active, set_active] = useState<number>(-1);
  const [problem, set_problem] = useState("");

  async function store(next: Config) {
    set_problem("");
    set_busy(true);
    try {
      await save({ kind: "orders", item_key: "main", body: next });
      set_editing(undefined);
    } catch (e) { set_problem(message(e)); }
    finally { set_busy(false); }
  }

  // เล่น Playlist หลักตามปกติ (เขียนทับ Slot 1..N + ลบช่องที่เหลือ + เรียก Slot 6)
  async function play_base() {
    if (!base || busy) return;
    set_busy(true); lock(true);
    try {
      const parts = resolve_entries(base.entries, assets);
      const clips: DeviceClip[] = [];
      for (const { clip, amount } of parts) {
        const asset = assets.find(a => a.src === clip.src);
        clips.push({ name: asset?.name ?? base.name, clip: await build_part(clip, amount) });
      }
      if (clips[0]) preview(clips[0].clip);
      if (connected) {
        await replace_slots(base.name, clips);
        notice(`เล่นชุดหลัก · ${base.name} (${clips.length} ช่อง)`);
      }
      set_active(-1);
    } catch (e) { notice(message(e)); }
    finally { set_busy(false); lock(false); }
  }

  // กดปุ่มออเดอร์: อัปเดตภาพนิ่ง/สื่อของปุ่มลง Slot 1 และลบ Slot 2-5 ให้ว่างทั้งหมด
  async function play_button(index: number) {
    if (busy) return;
    const btn = config.buttons[index];
    const asset = assets.find(a => a.id === btn.id);
    if (!asset) return notice("เลือกสื่อสำหรับปุ่มนี้ใหม่");
    set_busy(true); lock(true);
    try {
      const clip = await build_part(asset, asset.animated ? 1 : 10);
      preview(asset);
      if (connected) {
        await replace_slots(`ออเดอร์ · ${btn.name}`, [{ name: btn.name, clip }]);
        notice(`อัปเดตป้าย · ${btn.name} (ช่อง 1 + ลบช่อง 2–5 ว่าง)`);
      }
      set_active(index);
    } catch (e) { notice(message(e)); }
    finally { set_busy(false); lock(false); }
  }

  function edit(index: number) {
    set_problem("");
    set_editing({ index, button: config.buttons[index] ?? { name: "", id: assets[0]?.id ?? "", icon: "star" } });
  }
  const button = editing?.button;
  const selected = assets.find(a => a.id === button?.id);
  function patch(value: Partial<Button>) {
    if (editing) set_editing({ ...editing, button: { ...editing.button, ...value } });
  }

  return <div className="stack">
    <div className="row">
      <strong className="grow truncate">{base?.name || "เลือกชุดหลัก"}</strong>
      <button className="secondary" disabled={busy} onClick={() => set_setup(!setup)}>
        <Icon name={setup ? "check" : "edit"} size={18} />{setup ? "เสร็จ" : "จัดปุ่ม"}
      </button>
    </div>
    <label>เพลย์ลิสต์หลัก
      <select disabled={busy} value={config.base} onChange={e => void store({ ...config, base: e.target.value })}>
        {!base && <option disabled value={config.base}>ไม่พบชุดเดิม</option>}
        {choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
    {!setup && <button className="primary" disabled={busy || !base} onClick={play_base}>
      <Icon name="home" />{busy && active === -1 ? "กำลังอัปเดต…" : `เล่นชุดหลัก · ${base?.name ?? ""}`}
    </button>}
    <div className="tiles">
      {config.buttons.map((b, i) => <button key={i} disabled={busy}
        className={`card stack action ${active === i && !setup ? "selected" : ""}`}
        onClick={() => setup ? edit(i) : void play_button(i)}>
        <Icon name={setup ? "edit" : b.icon} size={29} />
        <strong className="truncate">{b.name}</strong>
        <small>{setup ? "แตะเพื่อแก้ไข" : "ทับช่อง 1 (ว่าง 2–5)"}</small>
      </button>)}
      {setup && config.buttons.length < 12 && <button className="card stack action" disabled={busy} onClick={() => edit(config.buttons.length)}>
        <Icon name="plus" />เพิ่มปุ่ม
      </button>}
    </div>
    <small className="muted">
      {connected ? "กดปุ่มเพื่ออัปเดตภาพนิ่งลงช่อง 1 และลบช่อง 2–5 ว่างทันที · กดเล่นชุดหลักเพื่อกลับเพลย์ลิสต์" : "ยังไม่เชื่อมต่อ · ลองกดดูตัวอย่างได้"}
    </small>
    {!editing && problem && <small className="danger">{problem}</small>}
    {editing && button && <Sheet title="ตั้งค่าปุ่ม" busy={busy} close={() => set_editing(undefined)}>
      <input aria-label="ชื่อปุ่ม" placeholder="ชื่อปุ่ม" value={button.name} maxLength={32} onChange={e => patch({ name: e.target.value })} />
      <div className="row wrap">{icons.map(icon => <button key={icon} aria-label={icon} className={`icon ${icon === button.icon ? "selected" : ""}`} onClick={() => patch({ icon })}><Icon name={icon} /></button>)}</div>
      <select aria-label="สื่อของปุ่ม" value={button.id} onChange={e => patch({ id: e.target.value })}>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <Screen clip={selected} small />
      {problem && <span className="danger">{problem}</span>}
      <button className="primary" disabled={busy || !selected || !button.name.trim()} onClick={() => {
        const buttons = [...config.buttons]; buttons[editing.index] = { ...button, name: button.name.trim() };
        void store({ ...config, buttons });
      }}>บันทึก</button>
      {editing.index < config.buttons.length && <button className="danger" disabled={busy} onClick={() => store({ ...config, buttons: config.buttons.filter((_, i) => i !== editing.index) })}>ลบปุ่ม</button>}
    </Sheet>}
  </div>;
}
