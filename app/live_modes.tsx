import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reel_clip, text_clip, type Clip } from "./media";
import type { ClockModeOptions } from "./ipixel_ble";
import type { DeviceClip } from "./panel_data";
import { is_change, type Change, type Item } from "./room_types";

type Props = {
  items: Item[];
  save: (change: Change) => Promise<void>;
  width: 48 | 96;
  connected: boolean;
  preview: (clip: Clip) => void;
  send: (clip: Clip) => Promise<void>;
  set_clock: (options: ClockModeOptions) => Promise<void>;
  replace_slots: (name: string, clips: DeviceClip[]) => Promise<void>;
  notice: (message: string) => void;
  lock: (active: boolean) => void;
};

const item_key = "main";
const pixel_font = "PixelThai";
const gold = "#ffcf54";
const roll_speeds = [
  { ms: 100, label: "0.1 วิ (ไวมาก)" },
  { ms: 200, label: "0.2 วิ" },
  { ms: 500, label: "0.5 วิ" },
] as const;

function room_body(items: Item[], kind: "game" | "clock") {
  return items.find(item => item.kind === kind && item.item_key === item_key)?.body;
}

function useDraft<T>(stored: T, frozen = false) {
  const source = JSON.stringify(stored);
  const [draft, set_draft] = useState<{ value: T; source: string | null }>({ value: stored, source });
  if (!frozen && draft.source !== null && draft.source !== source) set_draft({ value: stored, source });
  function update(value: T, saved = false) {
    set_draft({ value, source: saved ? source : null });
  }
  return [draft.value, update] as const;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ ลองอีกครั้ง";
}

type Action = "roll" | "stop" | "resend" | "save" | "reset" | "clock";
type Task = { action: Action; controller: AbortController };

function useTask({ notice, lock }: Props) {
  const current = useRef<Task | null>(null);
  const [busy, set_busy] = useState<Action | null>(null);

  useLayoutEffect(() => () => {
    if (current.current) {
      current.current.controller.abort();
      current.current = null;
      lock(false);
    }
  }, [lock]);

  async function run(action: Action, work: (task: Task) => Promise<void>) {
    if (current.current) return;
    const task = { action, controller: new AbortController() };
    current.current = task;
    set_busy(action);
    lock(true);
    try {
      await work(task);
    } catch (error) {
      if (!task.controller.signal.aborted) notice(message(error));
    } finally {
      if (current.current === task) {
        current.current = null;
        set_busy(null);
        lock(false);
      }
    }
  }
  return { busy, run };
}

type Game = { names: string[]; history: string[]; no_repeat: boolean; speed_ms: number };

function read_game(body?: Item["body"]): Game {
  function strings(value: unknown): string[] {
    return Array.isArray(value) && value.every(name => typeof name === "string" && name.trim() && !/[\r\n]/.test(name))
      ? value.map(name => name.trim()) : [];
  }
  const speed = typeof body?.speed_ms === "number" && roll_speeds.some(s => s.ms === body.speed_ms) ? body.speed_ms : 100;
  return { names: strings(body?.names), history: strings(body?.history), no_repeat: body?.no_repeat !== false, speed_ms: speed };
}

function pick(count: number) {
  const range = 2 ** 32;
  const limit = range - range % count;
  const word = new Uint32Array(1);
  do { crypto.getRandomValues(word); } while (word[0] >= limit);
  return word[0] % count;
}

function still(value: string, color: string, width: Props["width"]) {
  return text_clip(value, color, "still", 0, width, pixel_font);
}

export function LuckyDraw(props: Props) {
  const { items, width, preview, send, replace_slots, connected, save, notice } = props;
  const { busy, run } = useTask(props);
  const [game, update] = useDraft(read_game(room_body(items, "game")));
  const [rolling, set_rolling] = useState(false);
  const [entry, set_entry] = useState("");
  const [start, set_start] = useState("1");
  const [end, set_end] = useState("100");
  const [confirm_reset, set_confirm_reset] = useState(false);
  const names = [...new Set(game.names.map(name => name.trim()).filter(Boolean))];
  const winners = new Set(game.history);
  const pool = game.no_repeat ? names.filter(name => !winners.has(name)) : names;
  const winner = game.history.at(-1);
  const idle_text = winner || names[0] || "พร้อม";

  useEffect(() => {
    if (rolling || busy === "roll" || busy === "stop") return;
    let active = true;
    still(idle_text, winner ? gold : "#ffffff", width).then(clip => {
      if (active) preview(clip);
    }).catch(error => { if (active) notice(message(error)); });
    return () => { active = false; };
  }, [idle_text, winner, rolling, busy, width, preview, notice]);

  function append(values: string[]) {
    const next = [...new Set([...names, ...values])];
    if (next.length === names.length) {
      notice("มีรายการนี้แล้ว");
      return false;
    }
    update({ ...game, names: next });
    return true;
  }

  function generate() {
    const first = Number(start), last = Number(end);
    if (!start || !end || !Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last < first || last - first >= 1000) {
      return notice("ใส่เลขจำนวนเต็มจากน้อยไปมาก ไม่เกิน 1,000 รายการ");
    }
    append(Array.from({ length: last - first + 1 }, (_, i) => String(first + i)));
  }

  async function persist(next: Game) {
    if (next.names.some(name => name.length > 60)) throw new Error("ใช้ชื่อไม่เกิน 60 ตัวอักษรต่อบรรทัด");
    const change: Change = { kind: "game", item_key, body: next };
    if (!is_change(change)) throw new Error("ตรวจสอบชื่อ หรือลดจำนวนรายการและประวัติ");
    await save(change);
  }

  function store(reset: boolean) {
    void run(reset ? "reset" : "save", async ({ controller }) => {
      const next = { ...game, names, history: reset ? [] : game.history };
      await persist(next);
      if (controller.signal.aborted) return;
      update(next, true);
      set_rolling(false);
      set_confirm_reset(false);
      notice(reset ? "เริ่มรอบใหม่แล้ว" : "บันทึกรายชื่อแล้ว");
    });
  }

  // ส่ง GIF รันรายชื่อใน pool ลง Slot 1 + ลบ Slot 2-5 ว่าง + เรียก Slot 6 ให้บอร์ดขับล้วนๆ
  function start_roll() {
    if (!pool.length) return;
    void run("roll", async ({ controller }) => {
      set_confirm_reset(false);
      const reel = await reel_clip(pool, game.speed_ms, width);
      if (controller.signal.aborted) return;
      preview(reel);
      if (connected) {
        await replace_slots("สุ่มผู้โชคดี", [{ name: `รันรายชื่อ (${pool.length})`, clip: reel }]);
        notice("ส่งชุดรันรายชื่อลงบอร์ดแล้ว · กดหยุดเพื่อออกรางวัล");
      }
      if (!controller.signal.aborted) set_rolling(true);
    });
  }

  // สุ่มผู้ชนะแล้วส่งภาพนิ่ง PNG ขัดทับทันที
  function stop_roll() {
    if (!pool.length) {
      set_rolling(false);
      return;
    }
    void run("stop", async ({ controller }) => {
      const result = pool[pick(pool.length)];
      const next = { ...game, names, history: [...game.history, result] };
      await persist(next);
      const clip = await still(result, gold, width);
      if (controller.signal.aborted) return;
      preview(clip);
      if (connected) {
        try {
          await send(clip);
          notice(`ผู้ชนะ · ${result}`);
        } catch {
          notice("บันทึกผลแล้ว แต่ส่งไม่สำเร็จ · กดส่งผลอีกครั้งได้");
        }
      }
      if (!controller.signal.aborted) {
        update(next, true);
        set_rolling(false);
      }
    });
  }

  function resend() {
    if (!winner || !connected) return;
    void run("resend", async ({ controller }) => {
      const clip = await still(winner, gold, width);
      preview(clip);
      if (!controller.signal.aborted) {
        await send(clip);
        notice("ส่งภาพนิ่งผู้ชนะแล้ว");
      }
    });
  }

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row">
          <strong className="grow" aria-live="polite" style={{ overflowWrap: "anywhere" }}>
            {rolling ? "กำลังรันรายชื่อบนบอร์ด…" : winner ? `ผู้ชนะ · ${winner}` : "สุ่มผู้โชคดี"}
          </strong>
          {winner && !rolling && <button className="secondary" disabled={!!busy || !connected} onClick={resend}>ส่งผลอีกครั้ง</button>}
        </div>
        {rolling ? (
          <button className="primary" disabled={!!busy} onClick={stop_roll}>
            {busy === "stop" ? "กำลังส่งผล…" : "หยุด · ออกรางวัล!"}
          </button>
        ) : (
          <button className="primary" disabled={!!busy || !pool.length} onClick={start_roll}>
            {busy === "roll" ? "กำลังส่งชุดรันชื่อลงบอร์ด…" : !names.length ? "เพิ่มรายชื่อก่อนสุ่ม" : !pool.length ? "สุ่มครบแล้ว" : connected ? "เริ่มสุ่ม (รันบนบอร์ด)" : "เริ่มสุ่ม (พรีวิว)"}
          </button>
        )}
        <div className="row wrap">
          <label className="row grow">
            <input type="checkbox" checked={game.no_repeat} disabled={!!busy || rolling}
              onChange={e => update({ ...game, no_repeat: e.target.checked })} />ไม่ซ้ำ
          </label>
          <span className="muted">พร้อมสุ่ม {pool.length} / {names.length}</span>
        </div>
        <div className="row wrap" role="group" aria-label="ความเร็วการสลับชื่อ">
          {roll_speeds.map(({ ms, label }) => (
            <button key={ms} disabled={!!busy || rolling} aria-pressed={game.speed_ms === ms}
              className={`chip grow${game.speed_ms === ms ? " active" : ""}`}
              onClick={() => update({ ...game, speed_ms: ms })}>{label}</button>
          ))}
        </div>
        <small className="muted">บอร์ดรันรายชื่อเองในช่อง 1 (ลบช่อง 2–5 ว่าง) · กดหยุดเพื่อยิงภาพนิ่งผู้ชนะทับทันที</small>
      </div>
      <fieldset className="card stack" disabled={!!busy || rolling} style={{ margin: 0, minWidth: 0 }}>
        <div className="row">
          <strong className="grow">รายชื่อ</strong>
          <button className="secondary" onClick={() => store(false)}>บันทึก</button>
        </div>
        <form className="row" onSubmit={e => {
          e.preventDefault();
          if (entry.trim() && append([entry.trim()])) set_entry("");
        }}>
          <input className="grow" placeholder="ชื่อหรือเลข" aria-label="ชื่อหรือเลข" maxLength={60} value={entry}
            onChange={e => set_entry(e.target.value)} />
          <button className="secondary" disabled={!entry.trim()}>เพิ่ม</button>
        </form>
        <details>
          <summary>สร้างชุดตัวเลข</summary>
          <div className="row" style={{ marginTop: 10 }}>
            <label className="grow">จาก<input type="number" value={start} onChange={e => set_start(e.target.value)} /></label>
            <label className="grow">ถึง<input type="number" value={end} onChange={e => set_end(e.target.value)} /></label>
            <button className="secondary" onClick={generate}>เพิ่มชุด</button>
          </div>
        </details>
        <textarea aria-label="รายชื่อ บรรทัดละหนึ่งรายการ" rows={5} placeholder="พิมพ์หรือวางรายชื่อ บรรทัดละ 1 รายการ"
          value={game.names.join("\n")} onChange={e => update({ ...game, names: e.target.value.split("\n") })} />
        <small className="muted">บรรทัดละ 1 รายการ · ชื่อซ้ำนับครั้งเดียว</small>
      </fieldset>
      {!!game.history.length && <div className="card stack">
        <div className="row">
          <strong className="grow">ประวัติ · {game.history.length}</strong>
          {confirm_reset ? <>
            <button className="secondary" disabled={!!busy || rolling} onClick={() => set_confirm_reset(false)}>ยกเลิก</button>
            <button className="danger" disabled={!!busy || rolling} onClick={() => store(true)}>ล้างประวัติ</button>
          </> : <button className="secondary" disabled={!!busy || rolling} onClick={() => set_confirm_reset(true)}>เริ่มใหม่</button>}
        </div>
        <ol reversed style={{ maxHeight: 180, overflowY: "auto", overflowWrap: "anywhere", margin: 0, paddingInlineStart: "3em" }}>
          {[...game.history].reverse().map((name, i) => <li key={game.history.length - i}>{name}</li>)}
        </ol>
      </div>}
    </div>
  );
}

type ClockStyleInfo = {
  id: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  name: string;
  rows: string[];
  palette: Record<string, string>;
};

const clock_styles: ClockStyleInfo[] = [
  {
    id: 1,
    name: "หมวกฟ้า",
    rows: [
      "...bbbbbb...",
      "..bbbbbbbb..",
      ".bbbbbbbbbb.",
      "..wwwwwwww..",
      "..wkwwwwkw..",
      "..wwwwwwww..",
      "..wwwppwww..",
      "...wwwwww...",
      "...bbbbbb...",
      "..bbbbbbbb..",
    ],
    palette: { b: "#38a4ff", w: "#f5f5f5", k: "#18181b", p: "#ff9aa2" },
  },
  {
    id: 2,
    name: "นาฬิกาทราย",
    rows: [
      ".dddddddddd.",
      "..wwooooww..",
      "..woooooow..",
      "...woooow...",
      "....woow....",
      "....woow....",
      "...wwooww...",
      "..wwooooww..",
      "..woooooow..",
      ".dddddddddd.",
    ],
    palette: { d: "#c98a4b", w: "#c8d6e5", o: "#ff8c24" },
  },
  {
    id: 3,
    name: "กบกันฝน",
    rows: [
      "..gg....gg..",
      ".gwkg..gwkg.",
      "..gggggggg..",
      "..gggggggg..",
      "...gkkkkgg..",
      "..llllllll..",
      ".llllllllll.",
      ".llggllggll.",
      "..llllllll..",
      "...gg..gg...",
    ],
    palette: { g: "#22a842", w: "#ffffff", k: "#18181b", l: "#8cff3b" },
  },
  {
    id: 4,
    name: "ทามาก็อต",
    rows: [
      "....cccc....",
      "..cccccccc..",
      ".ccggggggcc.",
      ".ccgkgkggcc.",
      ".ccggggggcc.",
      ".ccggkkggcc.",
      ".ccggggggcc.",
      ".ccycycyccc.",
      "..cccccccc..",
      "....cccc....",
    ],
    palette: { c: "#6c7a96", g: "#8eff4d", k: "#183318", y: "#ffd24a" },
  },
  {
    id: 5,
    name: "ทีเร็กซ์",
    rows: [
      ".....ggggg..",
      "....ggwgggg.",
      "....ggggggg.",
      "....gggg....",
      ".g..gggggg..",
      ".gg.gggg....",
      "..gggggg....",
      "...gggg.....",
      "...gg.gg....",
      "...g...g....",
    ],
    palette: { g: "#1a7a34", w: "#ffffff" },
  },
  {
    id: 6,
    name: "กล่องยิ้ม",
    rows: [
      "..bbbbbbbb..",
      "..bkbffbkb..",
      "..bbbbbbbb..",
      "..bbkkkkbb..",
      "..bbbbbbbb..",
      ".rrrrrrrrrr.",
      ".rrkrrrrkrr.",
      ".rrrrrrrrrr.",
      ".rrrkkkkrrr.",
      ".rrrrrrrrrr.",
    ],
    palette: { b: "#2c7dff", f: "#2c7dff", r: "#ff3838", k: "#111111" },
  },
  {
    id: 7,
    name: "กรอบรุ้ง",
    rows: [
      "rrooyyggbbpp",
      "p..........r",
      "b.cc.c.cc..o",
      "g..c...c.c.y",
      "y..c.c.c.c.g",
      "o..c...c.c.b",
      "r.ccc..cc..p",
      "p..........r",
      "ppbbggyyoorr",
      "............",
    ],
    palette: {
      r: "#ff3b30", o: "#ff9500", y: "#ffd60a", g: "#34c759",
      b: "#32ade6", p: "#af52de", c: "#4aa3ff",
    },
  },
  {
    id: 8,
    name: "ปลุกแดง",
    rows: [
      ".rr......rr.",
      "rrr.rrrr.rrr",
      "..rrwwwwrr..",
      ".rrwwkwwwrr.",
      ".rrwwkwwwrr.",
      ".rrwwkkkwr..",
      ".rrwwwwwwrr.",
      "..rrwwwwrr..",
      "...rrrrrr...",
      "..dd....dd..",
    ],
    palette: { r: "#ff3333", w: "#f5f5f5", k: "#18181b", d: "#c8c8cc" },
  },
];

function ClockStyleIcon({ info }: { info: ClockStyleInfo }) {
  const w = info.rows[0].length;
  const h = info.rows.length;
  return (
    <svg width={32} height={28} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" aria-hidden="true">
      {info.rows.flatMap((row, y) =>
        [...row].flatMap((ch, x) => {
          const fill = info.palette[ch];
          return fill ? [<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />] : [];
        }),
      )}
    </svg>
  );
}

function read_clock(body?: Item["body"]) {
  const raw_style = typeof body?.style === "number" && Number.isInteger(body.style) && body.style >= 1 && body.style <= 8
    ? body.style : 1;
  return {
    style: raw_style,
    format_24: body?.format_24 !== false,
    show_date: body?.show_date !== false,
  };
}

export function Clock(props: Props) {
  const { items, width, preview, set_clock, connected, save, notice } = props;
  const { busy, run } = useTask(props);
  const [settings, update] = useDraft(read_clock(room_body(items, "clock")));

  useEffect(() => {
    let active = true;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const h = settings.format_24 ? now.getHours() : (now.getHours() % 12 || 12);
    const time = `${pad(h)}:${pad(now.getMinutes())}`;
    const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}`;
    const text = settings.show_date && width === 96 ? `${time} ${date}` : time;
    still(text, "#ffffff", width).then(clip => {
      if (active) preview(clip);
    }).catch(() => {});
    return () => { active = false; };
  }, [settings, width, preview]);

  function store() {
    void run("save", async ({ controller }) => {
      await save({ kind: "clock", item_key, body: settings });
      if (!controller.signal.aborted) {
        update(settings, true);
        notice("บันทึกการตั้งค่านาฬิกาแล้ว");
      }
    });
  }

  function apply() {
    if (!connected) return;
    void run("clock", async ({ controller }) => {
      await set_clock(settings);
      if (!controller.signal.aborted) {
        notice("ตั้งเวลาและเปิดนาฬิกาในตัวบอร์ดแล้ว (ปิดเว็บได้)");
      }
    });
  }

  return (
    <div className="stack">
      <button className="primary" disabled={!!busy || !connected} onClick={apply}>
        {busy === "clock" ? "กำลังตั้งเวลาบอร์ด…" : "ตั้งเวลาและเปิดนาฬิกาบอร์ด"}
      </button>
      <small className="muted">
        ใช้นาฬิกาในตัวบอร์ดโดยตรง ส่งคำสั่งครั้งเดียวแล้วปิดเว็บได้ (พรีวิวด้านบนเป็นตัวอย่างคร่าวๆ)
      </small>
      <fieldset className="card stack" disabled={!!busy} style={{ margin: 0, minWidth: 0 }}>
        <div className="stack" style={{ gap: 8 }}>
          <strong>รูปแบบหน้าปัดของบอร์ด</strong>
          <div className="tiles" role="group" aria-label="รูปแบบนาฬิกา">
            {clock_styles.map(info => (
              <button key={info.id} aria-pressed={settings.style === info.id}
                className={`card row${settings.style === info.id ? " selected" : ""}`}
                style={{ padding: "10px 12px", gap: 10 }}
                onClick={() => update({ ...settings, style: info.id })}>
                <ClockStyleIcon info={info} />
                <span className="grow truncate">
                  <strong style={{ display: "block", fontSize: 14 }}>{info.name}</strong>
                  <small className="muted">แบบ {info.id}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <select aria-label="รูปแบบเวลา" className="grow" value={settings.format_24 ? "24" : "12"}
            onChange={e => update({ ...settings, format_24: e.target.value === "24" })}>
            <option value="24">24 ชั่วโมง</option>
            <option value="12">12 ชั่วโมง</option>
          </select>
        </div>
        <label className="row">
          <input type="checkbox" checked={settings.show_date}
            onChange={e => update({ ...settings, show_date: e.target.checked })} />แสดงวันที่บนบอร์ด
        </label>
        <button className="secondary" onClick={store}>บันทึกการตั้งค่า</button>
      </fieldset>
    </div>
  );
}
