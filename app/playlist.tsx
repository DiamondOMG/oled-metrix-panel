import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Icon, Screen, Sheet } from "./controls";
import { AssetPicker, read_pref, write_pref } from "./asset_picker";
import { inspect_clip } from "./media";
import {
  build_part, demo, message, seconds, slots, type Asset, type DeviceClip, type Entry, type ModeProps, type Playlist,
} from "./panel_data";

type Row = Entry & { key: number };
type Drag = { pointer: number; from: number; to: number };

function rows(list: Playlist | null): Row[] {
  return list?.entries.map(({ id, amount }, key) => ({ key, id, amount })) ?? [];
}

function matches(list: Playlist, name: string, entries: Entry[]) {
  return list.name === name && list.entries.length === entries.length &&
    list.entries.every(({ id, amount }, i) => entries[i].id === id && entries[i].amount === amount);
}

// Built-ins are timed when loaded. Room GIFs may carry outdated metadata.
function useParts(entries: Row[], assets: Asset[]) {
  const [timings, set_timings] = useState(new Map<string, number>());
  useEffect(() => {
    const sources = new Set<string>();
    for (const entry of entries) {
      const asset = assets.find(a => a.id === entry.id);
      if (asset?.custom && asset.animated) sources.add(asset.src);
    }
    if (![...sources].some(src => !timings.has(src))) return;
    let active = true;
    void Promise.all([...sources].map(async src => {
      const ms = timings.get(src) ?? await inspect_clip(src).then(clip => clip.ms, () => 0);
      return [src, ms] as const;
    })).then(results => { if (active) set_timings(new Map(results)); });
    return () => { active = false; };
  }, [assets, entries, timings]);

  return entries.map(({ id, amount, key }) => {
    const asset = assets.find(a => a.id === id);
    const ms = asset?.custom && asset.animated ? timings.get(asset.src) : asset?.ms;
    const clip = asset && ms !== undefined && (!asset.animated || ms > 0) ? { ...asset, ms } : undefined;
    const duration = clip && Number.isInteger(amount) && amount >= 1 && amount <= 999
      ? (clip.animated ? clip.ms : 1000) * amount : 0;
    return { key, asset, clip, amount, duration };
  });
}

export function PlaylistEditor(props: ModeProps) {
  const { assets, lists, items, notice } = props;
  const initial_list = (() => {
    const saved_id = read_pref("panel-last-playlist");
    if (saved_id === "") return null;
    if (saved_id === demo.id) return demo;
    if (saved_id) {
      const found = lists.find(list => list.id === saved_id);
      if (found) return found;
    }
    return lists[0] ?? demo;
  })();
  const [base, set_base] = useState<Playlist | null>(initial_list);
  const [name, set_name] = useState(initial_list?.name ?? "");
  const [entries, set_entries] = useState(() => rows(initial_list));
  const [sheet, set_sheet] = useState<"add" | "copy" | "delete" | null>(null);
  const [copy_name, set_copy_name] = useState("");
  const [busy, set_busy] = useState<"save" | "upload" | null>(null);
  const [playing, set_playing] = useState<number | null>(null);
  const [drag, set_drag] = useState<Drag | null>(null);
  const list_node = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  const example = base?.id === demo.id;
  const saved = base && !example ? base : null;
  const current = lists.find(list => list.id === saved?.id);
  const stale = saved && (!current || !matches(saved, current.name, current.entries));
  const in_use = saved && items.some(item => item.kind === "orders" && item.body.base === saved.id);
  const dirty = base ? !matches(base, name, entries) : !!(name || entries.length);
  const parts = useParts(entries, assets);
  const ready = parts.length > 0 && parts.length <= slots.length && parts.every(part => part.duration > 0);
  const total = parts.reduce((sum, part) => sum + part.duration, 0);

  function stop() {
    window.clearTimeout(timer.current);
    set_playing(null);
  }

  function play(index: number) {
    const { clip, duration } = parts[index];
    if (!clip || !duration) return stop();
    props.preview(clip);
    set_playing(index);
    timer.current = window.setTimeout(() => play((index + 1) % parts.length), duration);
  }

  function update(next: Row[]) {
    stop();
    set_drag(null);
    set_entries(next);
  }

  function load(list: Playlist | null) {
    update(rows(list));
    set_base(list);
    set_name(list?.name ?? "");
    set_sheet(null);
    write_pref("panel-last-playlist", list?.id ?? "");
  }

  function select(id: string) {
    if (dirty && !window.confirm("ทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่?")) return;
    load(id === demo.id ? demo : lists.find(list => list.id === id) ?? null);
  }

  function add(asset: Asset) {
    if (example || entries.length >= slots.length) return;
    const key = Math.max(-1, ...entries.map(row => row.key)) + 1;
    update([...entries, { key, id: asset.id, amount: asset.animated ? 1 : 5 }]);
    set_sheet(null);
  }

  function move(from: number, to: number) {
    set_drag(null);
    if (from === to || to < 0 || to >= entries.length) return;
    const next = [...entries];
    next.splice(to, 0, ...next.splice(from, 1));
    update(next);
  }

  function point(event: PointerEvent<HTMLButtonElement>) {
    if (!drag || drag.pointer !== event.pointerId || !list_node.current) return;
    const cards = Array.from(list_node.current.children);
    const to = cards.findIndex(card => event.clientY <= card.getBoundingClientRect().bottom);
    const target = to < 0 ? cards.length - 1 : to;
    if (event.type === "pointerup") move(drag.from, target);
    else if (target !== drag.to) set_drag({ ...drag, to: target });
  }

  async function save(action: "save" | "copy" | "delete") {
    const remove = action === "delete";
    const replace = action !== "copy" && saved;
    const title = (action === "copy" ? copy_name : name).trim();
    if (busy || (replace && stale) || (remove ? !saved || in_use : !ready || !title)) return;
    stop();
    set_busy("save");
    try {
      const id = replace ? replace.id : crypto.randomUUID();
      const body = { name: title, entries: entries.map(({ id, amount }) => ({ id, amount })) };
      await props.save({ kind: "playlist", item_key: id, body: remove ? null : body });
      if (!mounted.current) return;
      load(remove ? null : { id, ...body });
      notice(remove ? "ลบเพลย์ลิสต์แล้ว" : "บันทึกเพลย์ลิสต์แล้ว");
    } catch (error) {
      if (mounted.current) notice(message(error));
    } finally {
      if (mounted.current) set_busy(null);
    }
  }

  async function upload() {
    if (busy || !ready || !name.trim() || stale) return;
    stop();
    set_busy("upload");
    const clips: DeviceClip[] = [];
    try {
      for (const { clip, amount } of parts) {
        if (!clip) return;
        clips.push({ name: clip.name, clip: await build_part(clip, amount) });
        if (!mounted.current) return;
      }
      props.install(name.trim(), clips);
    } catch (error) {
      if (mounted.current) notice(`ช่อง ${clips.length + 1} · ${message(error)}`);
    } finally {
      if (mounted.current) set_busy(null);
    }
  }

  return <div className="stack">
    <fieldset className="card stack" disabled={!!busy} style={{ margin: 0, minWidth: 0 }}>
      <div className="row">
        <Icon name="playlist" />
        <select className="grow" aria-label="เลือกเพลย์ลิสต์" value={base?.id ?? ""} onChange={e => select(e.target.value)}>
          <option value="">สร้างเพลย์ลิสต์ใหม่</option>
          <option value={demo.id}>ตัวอย่าง · {demo.name}</option>
          {saved && !current && <option value={saved.id}>{saved.name} · ถูกลบแล้ว</option>}
          {lists.filter(list => list.id !== demo.id).map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
        </select>
      </div>
      {example ? <small className="muted">บันทึกเป็นชุดใหม่ก่อนแก้ไขตัวอย่าง</small> :
        <input aria-label="ชื่อเพลย์ลิสต์" placeholder="ชื่อเพลย์ลิสต์" value={name} onChange={e => set_name(e.target.value)} />}
      {stale && <div className="stack" role="alert">
        <small className="danger">เพลย์ลิสต์ในห้องเปลี่ยนแล้ว บันทึกเป็นชุดใหม่เพื่อเก็บการแก้ไข</small>
        <button className="secondary" onClick={() => select(current?.id ?? "")}>{current ? "โหลดฉบับล่าสุด" : "เริ่มชุดใหม่"}</button>
      </div>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        {!example && <button className="secondary grow" disabled={!ready || !name.trim() || !!stale || !dirty} onClick={() => save("save")}>
          <Icon name="check" /> บันทึก
        </button>}
        {base && <button className="secondary grow" disabled={!ready} onClick={() => {
          stop(); set_copy_name(`${name.trim()} (สำเนา)`); set_sheet("copy");
        }}>บันทึกเป็นชุดใหม่</button>}
        {saved && <button className="icon danger" aria-label="ลบเพลย์ลิสต์" disabled={!!stale || !!in_use} onClick={() => { stop(); set_sheet("delete"); }}>
          <Icon name="delete" />
        </button>}
      </div>
      {in_use && <small className="muted">ใช้เป็นชุดหลักของออเดอร์อยู่ เปลี่ยนชุดหลักก่อนลบ</small>}
    </fieldset>

    <div className="row" style={{ fontVariantNumeric: "tabular-nums" }}>
      <strong className="grow">{entries.length} / {slots.length} ช่อง</strong>
      <Icon name="clock" size={18} /> รวม {ready || !entries.length ? seconds(total) : "—"}
    </div>
    <div className="tiles">
      <button className="secondary" disabled={!!busy || (!ready && playing === null)} onClick={() => playing === null ? play(0) : stop()}>
        <Icon name={playing === null ? "play" : "stop"} /> {playing === null ? "ดูตัวอย่าง" : "หยุดตัวอย่าง"}
      </button>
      <button className="primary" disabled={!!busy || !ready || !name.trim() || !!stale} onClick={upload}>
        <Icon name="upload" /> {busy === "upload" ? "กำลังเตรียม…" : "ส่งลงจอ"}
      </button>
    </div>
    {!example && <button className="secondary" disabled={!!busy || entries.length >= slots.length} onClick={() => { stop(); set_sheet("add"); }}>
      <Icon name="plus" /> {entries.length >= slots.length ? "ครบ 5 ช่องแล้ว" : "เพิ่มสื่อ"}
    </button>}
    <div className="stack" ref={list_node}>
      {parts.map(({ key, asset, clip, amount, duration }, i) => <fieldset key={key} className="card stack" disabled={!!busy}
        style={{ margin: 0, minWidth: 0, gap: 8, outline: (drag ? drag.to === i : playing === i) ? "2px solid #ff5148" : undefined }}>
        <div className="row">
          <span className={playing === i ? "chip active" : "chip"}>{i + 1}</span>
          <strong className="grow truncate">{asset?.name ?? "ไม่พบสื่อในคลัง"}</strong>
          {!example && <button className="icon danger" aria-label={`นำช่อง ${i + 1} ออก`} onClick={() => update(entries.filter(row => row.key !== key))}>
            <Icon name="close" />
          </button>}
        </div>
        <Screen clip={asset} small />
        <div className="row" style={{ flexWrap: "wrap" }}>
          <small className="muted grow">{!asset ? "เลือกสื่อใหม่" : !clip ? "ตรวจสอบเวลา GIF ไม่ได้" :
            clip.animated ? `${seconds(clip.ms)} / รอบ × ${amount || "—"} รอบ` : "ภาพนิ่ง"}</small>
          <strong>{duration ? seconds(duration) : "—"}</strong>
        </div>
        {!example && <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
          <button className="icon" aria-label={`ลากช่อง ${i + 1} เพื่อเรียงใหม่`} disabled={entries.length < 2}
            style={{ touchAction: "none", userSelect: "none", cursor: drag?.from === i ? "grabbing" : "grab" }}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              set_drag({ pointer: event.pointerId, from: i, to: i });
            }}
            onPointerMove={point} onPointerUp={point} onLostPointerCapture={() => set_drag(null)} onPointerCancel={() => set_drag(null)}>
            <Icon name="handle" />
          </button>
          <button className="icon" aria-label={`เลื่อนช่อง ${i + 1} ขึ้น`} disabled={!i} onClick={() => move(i, i - 1)}><Icon name="up" /></button>
          <button className="icon" aria-label={`เลื่อนช่อง ${i + 1} ลง`} disabled={i === entries.length - 1} onClick={() => move(i, i + 1)}><Icon name="down" /></button>
          {asset && <label className="row" style={{ marginLeft: "auto" }}>
            <input type="number" inputMode="numeric" min={1} max={999} step={1} style={{ width: 76 }}
              aria-label={`${asset.animated ? "จำนวนรอบ" : "วินาที"} ช่อง ${i + 1}`} value={amount || ""}
              onChange={e => update(entries.map(row => row.key === key ? { ...row, amount: Number(e.target.value) } : row))} />
            {asset.animated ? "รอบ" : "วิ"}
          </label>}
        </div>}
        {clip && !duration && <small className="danger">ระบุจำนวนเต็ม 1–999</small>}
      </fieldset>)}
    </div>

    {sheet === "add" && <Sheet title="เลือกสื่อ" close={() => set_sheet(null)}>
      <AssetPicker assets={assets} on_pick={add} />
    </Sheet>}
    {sheet === "copy" && <Sheet title="บันทึกเป็นชุดใหม่" busy={!!busy} close={() => set_sheet(null)}>
      <input aria-label="ชื่อชุดใหม่" value={copy_name} disabled={!!busy} onChange={e => set_copy_name(e.target.value)} />
      <button className="primary" disabled={!!busy || !copy_name.trim() || !ready} onClick={() => save("copy")}>บันทึก</button>
    </Sheet>}
    {sheet === "delete" && saved && <Sheet title="ลบเพลย์ลิสต์?" busy={!!busy} close={() => set_sheet(null)}>
      <strong className="truncate">{saved.name}</strong>
      <small className="muted">{stale ? "เพลย์ลิสต์ในห้องเปลี่ยนแล้ว" : in_use ? "เปลี่ยนชุดหลักของออเดอร์ก่อนลบ" : "ลบออกจากห้องโดยไม่ลบสื่อในคลัง"}</small>
      <button className="primary" disabled={!!busy || !!stale || !!in_use} onClick={() => save("delete")}>ยืนยันการลบ</button>
    </Sheet>}
  </div>;
}
