import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Icon, Screen, Sheet } from "./controls";
import { asset_categories, read_pref, write_pref } from "./asset_picker";
import { import_clip, text_clip, type Clip, type TextColorMode } from "./media";
import type { SceneCategory } from "./default_scenes";
import { message, seconds, type Asset, type ModeProps } from "./panel_data";
import { is_change, is_record, type Item } from "./room_types";

type Lettering = {
  text: string;
  color: string;
  color_mode: TextColorMode;
  color2: string;
  font: "PixelThai" | "PanelThai" | "PanelRound";
  motion: "still" | "left" | "right";
  speed: number;
};
type Source = Lettering | File;
type Draft = { source: Source; name: string; original?: Item };
const blank: Lettering = {
  text: "", color: "#ffffff", color_mode: "solid", color2: "#38bdf8",
  font: "PixelThai", motion: "still", speed: 24,
};
const motions = [["still", "นิ่ง"], ["left", "เลื่อนซ้าย"], ["right", "เลื่อนขวา"]] as const;
const fonts = [["PixelThai", "พิกเซลบาง"], ["PanelRound", "พิกเซลหนา"]] as const;
const color_modes: [TextColorMode, string][] = [["solid", "สีเดียว"], ["pair", "ไล่ 2 สี"], ["rainbow", "สีรุ้ง"]];

function read_text({ text, color, color_mode, color2, font, motion, speed }: Item["body"]): Lettering | undefined {
  if (typeof text !== "string" || text.length > 512 || typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color) ||
      (font !== "PixelThai" && font !== "PanelThai" && font !== "PanelRound") || (motion !== "still" && motion !== "left" && motion !== "right") ||
      typeof speed !== "number" || !Number.isInteger(speed) || speed < 1 || speed > 120) return;
  const mode: TextColorMode = color_mode === "pair" || color_mode === "rainbow" ? color_mode : "solid";
  const second = typeof color2 === "string" && /^#[0-9a-f]{6}$/i.test(color2) ? color2 : "#38bdf8";
  return { text, color, color_mode: mode, color2: second, font, motion, speed };
}

function in_use(id: string, { lists, items }: ModeProps) {
  if (lists.some(list => list.entries.some(entry => entry.id === id))) return true;
  return items.some(({ kind, body }) => {
    const entries = kind === "orders" ? body.buttons : kind === "playlist" ? body.entries : null;
    return Array.isArray(entries) && entries.some(entry => is_record(entry) && entry.id === id);
  });
}

function Editor({ draft, width, notice, close, save }: {
  draft: Draft; width: ModeProps["width"]; notice: ModeProps["notice"]; close: () => void;
  save: (name: string, clip: Clip, lettering?: Lettering) => Promise<void>;
}) {
  const [source, set_source] = useState(draft.source);
  const [name, set_name] = useState(draft.name);
  const [saving, set_saving] = useState(false);
  const [error, set_error] = useState("");
  const [result, set_result] = useState<{ source: Source; width: number; clip?: Clip; error?: string }>();
  const lettering = "motion" in source ? source : undefined;
  const empty = lettering && !lettering.text.trim();
  // An old render must never be saved with the new settings, even during debounce.
  const current = result?.source === source && result.width === width ? result : undefined;
  const report = useEffectEvent((reason: string) => notice(reason));

  useEffect(() => {
    if ("motion" in source && !source.text.trim()) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const clip = "motion" in source
          ? await text_clip(
            source.text, source.color, source.motion, source.speed, width,
            `${source.font}, sans-serif`, source.color_mode, source.color2,
          )
          : await import_clip(source, width);
        if (active) set_result({ source, width, clip });
      } catch (cause) {
        if (!active) return;
        const error = message(cause);
        set_result({ source, width, error });
        report(error);
      }
    }, "motion" in source ? 220 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [source, width]);

  function update(patch: Partial<Lettering>) {
    if (lettering) set_source({ ...lettering, ...patch });
    set_error("");
  }

  const title = name.trim() || lettering?.text.trim() || "";
  async function submit() {
    if (saving || !current?.clip || !title) return;
    set_saving(true);
    try {
      await save(title, current.clip, lettering);
    } catch (cause) {
      set_saving(false);
      set_error(message(cause));
      notice(message(cause));
    }
  }

  return <Sheet title={draft.original ? "แก้ไขข้อความ" : lettering ? "สร้างข้อความ" : "นำเข้าสื่อ"} close={close} busy={saving}>
    <Screen clip={current?.clip} />
    {!empty && !current && <small className="muted" role="status">กำลังสร้างตัวอย่าง…</small>}
    {lettering && <>
      <input aria-label="ข้อความบนป้าย" placeholder="พิมพ์ข้อความบนป้าย" maxLength={512} disabled={saving}
        value={lettering.text} onChange={e => update({ text: e.target.value })} />
      <div className="row" role="group" aria-label="แบบอักษร">
        {fonts.map(([font, label]) => <button key={font} disabled={saving} aria-pressed={lettering.font === font}
          className={`chip grow${lettering.font === font ? " active" : ""}`}
          onClick={() => update({ font })}>{label}</button>)}
      </div>
      <div className="row wrap" role="group" aria-label="สีข้อความ">
        {color_modes.map(([mode, label]) => <button key={mode} disabled={saving} aria-pressed={lettering.color_mode === mode}
          className={`chip grow${lettering.color_mode === mode ? " active" : ""}`}
          onClick={() => update({ color_mode: mode })}>{label}</button>)}
        {lettering.color_mode !== "rainbow" && <input type="color" aria-label="สีข้อความ" style={{ width: 44, height: 40, padding: 4 }} disabled={saving}
          value={lettering.color} onChange={e => update({ color: e.target.value })} />}
        {lettering.color_mode === "pair" && <input type="color" aria-label="สีปลายทาง" style={{ width: 44, height: 40, padding: 4 }} disabled={saving}
          value={lettering.color2} onChange={e => update({ color2: e.target.value })} />}
      </div>
      <div className="row" role="group" aria-label="การเคลื่อนไหว" style={{ flexWrap: "wrap" }}>
        {motions.map(([motion, label]) => <button key={motion} disabled={saving} aria-pressed={lettering.motion === motion}
          className={`chip grow${lettering.motion === motion ? " active" : ""}`}
          onClick={() => update({ motion })}>{label}</button>)}
      </div>
      {lettering.motion !== "still" && <label>ความเร็ว · {lettering.speed} px/s
        <input type="range" min={1} max={120} value={lettering.speed} disabled={saving}
          onChange={e => update({ speed: e.target.valueAsNumber })} />
      </label>}
    </>}
    <label>ชื่อในคลัง
      <input placeholder={lettering ? "ใช้ข้อความบนป้าย" : "ตั้งชื่อสื่อ"} value={name} disabled={saving}
        onChange={e => { set_name(e.target.value); set_error(""); }} />
    </label>
    {(current?.error || error) && <small className="danger" role="alert">{current?.error || error}</small>}
    <button className="primary" disabled={saving || !current?.clip || !title} onClick={submit}>
      {saving ? "กำลังบันทึก…" : draft.original ? "บันทึกการแก้ไข" : "บันทึกในคลัง"}
    </button>
  </Sheet>;
}

export function Gallery(props: ModeProps) {
  const { assets, items, connected, width, preview, notice } = props;
  const file_input = useRef<HTMLInputElement>(null);
  const [mine, set_mine] = useState(() => read_pref("panel-gallery-tab") === "mine");
  const [cat, set_cat] = useState<"all" | SceneCategory>(() => {
    const saved = read_pref("panel-gallery-cat");
    return asset_categories.some(([k]) => k === saved) ? (saved as "all" | SceneCategory) : "all";
  });
  const [selected, set_selected] = useState<Asset>();
  const [draft, set_draft] = useState<Draft>();
  const [busy, set_busy] = useState<"send" | "delete">();
  const visible = assets.filter(asset => {
    if (!!asset.custom !== mine) return false;
    if (!mine && cat !== "all") return (asset.category ?? "other") === cat;
    return true;
  });
  const active = visible.find(asset => asset.id === selected?.id && asset.src === selected.src);
  const original = active?.custom && active.id.startsWith("user-") ?
    items.find(item => item.kind === "content" && item.item_key === active.id) : undefined;
  const lettering = original && read_text(original.body);

  function select(asset: Asset) {
    set_selected(asset);
    preview(asset);
  }

  async function send() {
    if (!active || !connected || busy) return;
    set_busy("send");
    props.lock(true);
    try {
      await props.send(active);
      notice("ส่งขึ้นป้ายชั่วคราวแล้ว");
    } catch (cause) {
      notice(message(cause));
    } finally {
      props.lock(false);
      set_busy(undefined);
    }
  }

  async function save(name: string, { src, ms, animated }: Clip, text?: Lettering) {
    const previous = draft?.original;
    const item_key = previous?.item_key ?? `user-${crypto.randomUUID()}`;
    const stored = items.find(item => item.kind === "content" && item.item_key === item_key);
    if (!draft || (previous && !stored) || (!previous && stored) ||
        (previous && stored && Object.keys(previous.body).some(key => stored.body[key] !== previous.body[key]))) {
      throw new Error("ข้อมูลในคลังเปลี่ยนแล้ว กรุณาเปิดใหม่");
    }
    const body = { ...stored?.body, src, ms, animated, name, ...text };
    const change = { kind: "content", item_key, body } as const;
    if (!is_change(change)) throw new Error("ตรวจสอบชื่อและข้อความอีกครั้ง ไม่รองรับลิงก์หรือข้อมูลขนาดใหญ่");
    await props.save(change);
    set_draft(undefined);
    set_mine(true);
    select({ id: item_key, custom: true, src, ms, animated, name });
    notice("บันทึกในคลังแล้ว");
  }

  async function remove() {
    if (!active || !original || busy) return;
    if (in_use(active.id, props)) return notice("นำสื่อนี้ออกจากเพลย์ลิสต์และปุ่มออเดอร์ก่อนลบ");
    if (!window.confirm(`ลบ “${active.name}” ออกจากคลังหรือไม่`)) return;
    set_busy("delete");
    try {
      await props.save({ kind: "content", item_key: active.id, body: null });
      set_selected(undefined);
      notice("ลบสื่อแล้ว");
    } catch (cause) {
      notice(message(cause));
    } finally {
      set_busy(undefined);
    }
  }

  return <div className="stack">
    <div className="tiles">
      <button className="secondary" disabled={!!busy} onClick={() => set_draft({ source: blank, name: "" })}>
        <Icon name="text" /> สร้างข้อความ
      </button>
      <button className="secondary" disabled={!!busy} onClick={() => file_input.current?.click()}>
        <Icon name="upload" /> PNG / GIF
      </button>
    </div>
    <input ref={file_input} hidden type="file" accept="image/png,image/gif" aria-label="นำเข้า PNG หรือ GIF"
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) set_draft({ source: file, name: file.name.replace(/\.(png|gif)$/i, "") });
      }} />
    <div className="row" role="group" aria-label="คลังสื่อ">
      {[false, true].map(custom => <button key={String(custom)} disabled={!!busy} aria-pressed={custom === mine}
        className={`chip${custom === mine ? " active" : ""}`}
        onClick={() => { if (mine !== custom) { set_mine(custom); write_pref("panel-gallery-tab", custom ? "mine" : "builtin"); set_selected(undefined); } }}>
        {custom ? "ของฉัน" : "พร้อมใช้"}
      </button>)}
    </div>
    {!mine && <div className="row wrap" role="group" aria-label="หมวดหมู่พร้อมใช้" style={{ gap: 6 }}>
      {asset_categories.map(([key, label]) => <button key={key} disabled={!!busy} aria-pressed={cat === key}
        className={`chip${cat === key ? " active" : ""}`}
        onClick={() => { if (cat !== key) { set_cat(key); write_pref("panel-gallery-cat", key); set_selected(undefined); } }}>
        {label}
      </button>)}
    </div>}
    <div className="tiles">
      {visible.map(asset => <button key={asset.id} className={`card stack${active === asset ? " selected" : ""}`}
        style={{ minWidth: 0, textAlign: "left", gap: 8 }} aria-pressed={active === asset} disabled={!!busy}
        onClick={() => select(asset)}>
        <Screen small clip={asset} />
        <strong className="truncate">{asset.name}</strong>
        <small className="muted">{asset.animated ? `GIF · ${seconds(asset.ms)}` : "ภาพนิ่ง"}</small>
      </button>)}
    </div>
    {!visible.length && <p className="muted">{mine ? "ยังไม่มีสื่อ ลองสร้างข้อความหรือนำเข้าภาพ" : "ยังไม่มีสื่อพร้อมใช้"}</p>}
    {active && <div className="card stack" style={{ position: "sticky", bottom: "max(12px, env(safe-area-inset-bottom))" }}>
      <div className="row">
        <strong className="grow truncate">{active.name}</strong>
        {original && lettering && <button className="icon" aria-label="แก้ไขข้อความ" disabled={!!busy}
          onClick={() => set_draft({ original, source: lettering, name: active.name === lettering.text.trim() ? "" : active.name })}>
          <Icon name="edit" />
        </button>}
        {original && <button className="icon danger" aria-label="ลบสื่อ" disabled={!!busy} onClick={remove}><Icon name="delete" /></button>}
      </div>
      <button className="primary" disabled={!connected || !!busy} onClick={send}>
        <Icon name="send" /> {busy === "send" ? "กำลังส่ง…" : connected ? "ส่งขึ้นป้ายชั่วคราว" : "เชื่อมต่อป้ายก่อนส่ง"}
      </button>
    </div>}
    {draft && <Editor draft={draft} width={width} notice={notice} close={() => set_draft(undefined)} save={save} />}
  </div>;
}
