"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Gallery } from "./gallery";
import { PlaylistEditor } from "./playlist";
import { Orders } from "./orders";
import { Clock, LuckyDraw } from "./live_modes";
import { AiStudio } from "./ai_studio";
import { Icon, Screen, Sheet } from "./controls";
import { Install, Slots, useDevice, type Plan } from "./device";
import { custom_assets, default_assets, message, playlists, type Asset, type ModeProps } from "./panel_data";
import { use_room } from "./use_room";
import type { Clip } from "./media";

const modes = {
  playlist: { title: "เพลย์ลิสต์", color: "#ff6257", component: PlaylistEditor },
  gallery: { title: "คลังสื่อ", color: "#e6b3ff", component: Gallery },
  clock: { title: "เวลาและวันที่", color: "#96c5ff", component: Clock },
  game: { title: "สุ่มผู้โชคดี", color: "#a9e4ab", component: LuckyDraw },
  orders: { title: "ออเดอร์", color: "#ffcb86", component: Orders },
  ai: { title: "AI Studio", color: "#7ce8ff", component: AiStudio },
  slots: { title: "ช่องบนจอ", color: "#dfdfdf", component: Slots },
};
type Mode = keyof typeof modes;
type Room = ReturnType<typeof use_room>;

function Brand() {
  return <div className="row brand"><span className="mark" aria-hidden="true" />Pixel Home</div>;
}

function Login({ room, clip }: { room: Room; clip?: Clip }) {
  const [code, set_code] = useState("");
  return <main className="panel welcome">
    <section className="login stack">
      <Brand />
      <div className="bezel"><Screen clip={clip} /></div>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        if (code.trim() && !room.syncing) void room.join(code.trim()).catch(() => {});
      }}>
        <label htmlFor="room">รหัสห้อง</label>
        <input type="password" placeholder="กรอกรหัสห้อง" value={code} id="room" maxLength={128} autoComplete="off" onChange={event => set_code(event.target.value)} />
        <button className="primary" disabled={!room.ready || room.syncing || !code.trim() || !room.online}>
          {room.ready && !room.online ? <Icon name="offline" /> : room.syncing ? "กำลังเข้าห้อง…" : <>เข้าห้อง <Icon name="next" size={18} /></>}
        </button>
        {room.error && <small role="alert" className="danger">{room.error}</small>}
      </form>
    </section>
  </main>;
}

function Home({ data, open }: { data: ModeProps; open: (mode: Mode) => void }) {
  const ai_pending = data.items.filter(i => i.kind === "content" && i.item_key.startsWith("ai-job-") &&
    (i.body.status === "pending" || i.body.status === "processing")).length;
  const detail = {
    gallery: `${data.assets.length} รายการ`, playlist: `${data.lists.length} ชุด`,
    clock: "Clock", game: "Lucky Draw", orders: "Coffee Bar",
    ai: ai_pending ? `กำลังสร้าง ${ai_pending}` : "Company OS",
    slots: `${data.items.filter(i => i.kind === "slot" && !i.body.uncertain).length} / 5`,
  };
  return <nav className="tiles dashboard" aria-label="เมนูหลัก">
    {(Object.keys(modes) as Mode[]).map(key => <button key={key} className="card tile" style={{ "--tint": modes[key].color } as CSSProperties} onClick={() => open(key)}>
      <span className="row"><span className="mode-icon"><Icon name={key} size={25} /></span><Icon name="next" size={17} /></span>
      <strong>{modes[key].title}</strong><small>{detail[key]}</small>
    </button>)}
  </nav>;
}

function Dashboard({ room, defaults, width, set_width }: {
  room: Room; defaults: Asset[]; width: 48 | 96; set_width: (w: 48 | 96) => void;
}) {
  const [mode, set_mode] = useState<Mode>();
  const [clip, preview] = useState<Clip>();
  const [settings, set_settings] = useState(false);
  const [busy, lock] = useState(false);
  const [plan, set_plan] = useState<Plan>();
  const [toast, set_toast] = useState<{ text: string }>();
  const notice = useCallback((text: string) => set_toast({ text }), []);
  const device = useDevice(notice);
  const assets = useMemo(() => [...defaults, ...custom_assets(room.items)], [room.items, defaults]);
  const lists = useMemo(() => playlists(room.items), [room.items]);
  const pending = busy || device.connecting;
  const connected = !!device.name;
  const ModePage = mode && modes[mode].component;
  const sync_icon = !room.online ? "offline" : room.syncing || room.pending ? "sync" : "cloud";
  const data: ModeProps = {
    items: room.items, assets, lists, save: room.save, sync: room.sync, width, notice, preview, connected, lock,
    send: device.send, show: device.show, set_clock: device.set_clock,
    replace_slots: (name, clips) => device.replace_slots(name, clips, room.save),
    install: (name, clips) => set_plan({ name, clips }),
  };
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => set_toast(undefined), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);

  function open(next?: Mode) {
    set_mode(next); preview(undefined); window.scrollTo(0, 0);
  }
  return <main className="panel shell">
    <div className="top">
      <header className="row">
        {mode ? <><button className="icon" disabled={pending} aria-label="หน้าหลัก" onClick={() => open()}><Icon name="back" /></button><h1 className="grow">{modes[mode].title}</h1></> : <div className="grow"><Brand /></div>}
        <button className={`icon status ${room.error && room.online ? "danger" : ""}`} aria-label={room.online ? "ซิงก์" : "ออฟไลน์"} disabled={room.syncing || !room.online || pending} onClick={() => room.sync().then(() => notice("ซิงก์แล้ว")).catch(e => notice(message(e)))}><Icon name={sync_icon} /></button>
        <button className="icon" aria-label="ตั้งค่า" disabled={pending} onClick={() => set_settings(true)}><Icon name="settings" /></button>
      </header>
      <section className="device">
        <div className="row device-line">
          <span className="grow">LED <span className="dot" /> 96 × 16 {width === 48 && " / 48"}</span>
          <button className={`connect ${connected ? "online" : ""}`} disabled={pending} onClick={() => device.toggle()} aria-label={connected ? "ตัดการเชื่อมต่อจอ" : "เชื่อมต่อจอ"}>
            <Icon name="bluetooth" size={17} />{device.connecting ? "กำลังเชื่อม…" : connected ? "เชื่อมต่อแล้ว" : "เชื่อมต่อจอ"}
          </button>
        </div>
        <div className="bezel"><Screen clip={clip ?? defaults[0]} /></div>
      </section>
    </div>
    {ModePage ? <ModePage {...data} /> : <Home data={data} open={open} />}
    {settings && <Sheet title="ตั้งค่า" close={() => set_settings(false)}>
      <div className="row"><Icon name="bluetooth" /><strong className="truncate">{device.name || "ไม่ได้เชื่อมต่อจอ"}</strong></div>
      <label className="row"><input type="checkbox" checked={width === 48} onChange={e => { set_width(e.target.checked ? 48 : 96); preview(undefined); }} />จอทดสอบ · สร้างสื่อฝั่งซ้าย 48 px</label>
      <div className="row"><Icon name={sync_icon} /><span className="grow">ข้อมูลรอซิงก์ {room.pending}</span>
        <button className="secondary" disabled={!room.online || room.syncing} onClick={() => room.sync().catch(() => {})}>ซิงก์</button>
      </div>
      {room.error && room.online && <small role="alert" className="danger">{room.error}</small>}
      <a className="secondary" href="/test">หน้าทดสอบ BLE <Icon name="next" size={16} /></a>
      <button className="danger" disabled={room.syncing || !room.online} onClick={() => { if (window.confirm("ออกจากห้องนี้?")) void room.leave().catch(() => {}); }}>ออกจากห้อง</button>
    </Sheet>}
    {plan && <Install plan={plan} device={device} items={room.items} save={room.save} close={() => set_plan(undefined)} notice={notice} />}
    {toast && <div role="status" className="toast">{toast.text}</div>}
  </main>;
}

export default function Page() {
  const room = use_room();
  const [width, set_width] = useState<48 | 96>(96);
  const [defaults, set_defaults] = useState<Asset[]>([]);
  const [error, set_error] = useState("");
  useEffect(() => {
    let active = true;
    const preferred = localStorage.getItem("panel-width") === "48" ? 48 : 96;
    default_assets(preferred).then(assets => {
      if (active) { set_width(preferred); set_defaults(assets); }
    }).catch(e => { if (active) set_error(message(e)); });
    return () => { active = false; };
  }, [width]);
  if (error) return <main className="panel welcome"><p role="alert">{error}</p></main>;
  if (!room.joined) return <Login room={room} clip={defaults[0]} />;
  return <Dashboard key={room.tag} room={room} defaults={defaults} width={width} set_width={value => {
    localStorage.setItem("panel-width", String(value)); set_width(value);
  }} />;
}
