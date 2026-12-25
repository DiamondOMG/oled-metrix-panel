import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { text_clip, type Clip } from "./media";
import { is_change, type Change, type Item } from "./room_types";

// Nested under the client panel: callbacks, including the temporary slot 0
// writer, stay on the client side of the Next.js boundary.
type Props = {
  items: Item[];
  save: (change: Change) => Promise<void>;
  width: 48 | 96;
  connected: boolean;
  preview: (clip: Clip) => void;
  send: (clip: Clip) => Promise<void>;
  notice: (message: string) => void;
  lock: (active: boolean) => void;
};

const item_key = "main";
const font = "PanelRound, PanelThai, sans-serif";
const gold = "#ffcf54";

function room_body(items: Item[], kind: "game" | "clock") {
  return items.find(item => item.kind === kind && item.item_key === item_key)?.body;
}

// Sync replaces object identities even when nothing changed. Keep edits (and
// the running clock's settings) stable across unrelated room refreshes.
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

type Action = "draw" | "resend" | "save" | "reset" | "clock";
type Task = { action: Action; controller: AbortController; linked: boolean };

function useTask({ connected, notice, lock }: Props) {
  const current = useRef<Task | null>(null);
  const [busy, set_busy] = useState<Action | null>(null);

  useLayoutEffect(() => {
    const task = current.current;
    if (!connected && task?.linked) {
      task.linked = false;
      if (task.action === "clock") task.controller.abort();
      notice(task.action === "clock" ? "จอหลุด · หยุดส่งเวลาแล้ว" : "จอหลุด · ดูผลบนมือถือได้");
    }
  }, [connected, notice]);

  useLayoutEffect(() => () => {
    if (current.current) {
      current.current.controller.abort();
      current.current = null;
      lock(false);
    }
  }, [lock]);

  async function run(action: Action, work: (task: Task) => Promise<void>) {
    if (current.current) return;
    const task = { action, controller: new AbortController(), linked: connected && action !== "save" && action !== "reset" };
    current.current = task;
    set_busy(action);
    lock(true);
    try {
      await work(task);
    } catch (error) {
      if (!task.controller.signal.aborted) notice(message(error));
    } finally {
      // A BLE write in flight cannot be cancelled. Don't unlock or start a
      // second writer until its promise settles, even after pressing Stop.
      if (current.current === task) {
        current.current = null;
        set_busy(null);
        lock(false);
      }
    }
  }
  return { busy, run, stop: () => current.current?.controller.abort() };
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const timer = window.setTimeout(done, ms);
    function done() {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}

type Game = { names: string[]; history: string[]; no_repeat: boolean };

function read_game(body?: Item["body"]): Game {
  function strings(value: unknown): string[] {
    return Array.isArray(value) && value.every(name => typeof name === "string" && name.trim() && !/[\r\n]/.test(name))
      ? value.map(name => name.trim()) : [];
  }
  return { names: strings(body?.names), history: strings(body?.history), no_repeat: body?.no_repeat !== false };
}

function pick(count: number) {
  // Discard the incomplete final bucket so every entry has equal probability.
  const range = 2 ** 32;
  const limit = range - range % count;
  const word = new Uint32Array(1);
  do { crypto.getRandomValues(word); } while (word[0] >= limit);
  return word[0] % count;
}

function still(value: string, color: string, width: Props["width"]) {
  return text_clip(value, color, "still", 0, width, font);
}

export function LuckyDraw(props: Props) {
  const { items, width, preview, send, connected, save, notice } = props;
  const { busy, run } = useTask(props);
  const [game, update] = useDraft(read_game(room_body(items, "game")));
  const [entry, set_entry] = useState("");
  const [start, set_start] = useState("1");
  const [end, set_end] = useState("100");
  const [confirm_reset, set_confirm_reset] = useState(false);
  const names = [...new Set(game.names.map(name => name.trim()).filter(Boolean))];
  const winners = new Set(game.history);
  const pool = game.no_repeat ? names.filter(name => !winners.has(name)) : names;
  const winner = game.history.at(-1);
  const idle_text = winner || names[0] || "พร้อม";
  const spinning = busy === "draw" || busy === "resend";

  useEffect(() => {
    if (spinning) return;
    let active = true;
    still(idle_text, winner ? gold : "#ffffff", width).then(clip => {
      if (active) preview(clip);
    }).catch(error => { if (active) notice(message(error)); });
    return () => { active = false; };
  }, [idle_text, winner, spinning, width, preview, notice]);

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
      set_confirm_reset(false);
      notice(reset ? "เริ่มรอบใหม่แล้ว" : "บันทึกรายชื่อแล้ว");
    });
  }

  function draw() {
    if (!pool.length) return;
    void run("draw", async task => {
      const { signal } = task.controller;
      set_confirm_reset(false);
      const result = pool[pick(pool.length)];
      const next = { ...game, names, history: [...game.history, result] };
      // Pin the previous result until the reveal, even when save immediately
      // echoes the new history. No frame or BLE error can undo a saved draw.
      update(game);
      await persist(next);
      try {
        let index = pick(pool.length);
        const delays = pool.length > 1 ? [55, 60, 70, 85, 105, 140, 190, 265, 370, 520] : [];
        for (const delay of [...delays, 0]) {
          if (signal.aborted) return;
          const clip = await still(delay ? pool[index] : result, delay ? "#ffffff" : gold, width);
          if (signal.aborted) return;
          preview(clip);
          if (task.linked) {
            try {
              await send(clip);
            } catch {
              if (task.linked && !signal.aborted) notice("ส่งไม่สำเร็จ · บันทึกผลแล้ว กดส่งผลอีกครั้งได้");
              task.linked = false;
            }
          }
          if (delay) {
            await pause(delay, signal);
            index = (index + 1) % pool.length;
          }
        }
      } finally {
        if (!signal.aborted) update(next, true);
      }
    });
  }

  function resend() {
    if (!winner || !connected) return;
    void run("resend", async task => {
      const clip = await still(winner, gold, width);
      if (task.linked && !task.controller.signal.aborted) await send(clip);
    });
  }

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row">
          <strong className="grow" aria-live="polite" style={{ overflowWrap: "anywhere" }}>
            {busy === "draw" ? "กำลังสุ่ม…" : winner ? `ผู้ชนะ · ${winner}` : "สุ่มผู้โชคดี"}
          </strong>
          {winner && <button className="secondary" disabled={!!busy || !connected} onClick={resend}>ส่งผลอีกครั้ง</button>}
        </div>
        <button className="primary" disabled={!!busy || !pool.length} onClick={draw}>
          {busy === "draw" ? "กำลังสุ่ม…" : !names.length ? "เพิ่มรายชื่อก่อนสุ่ม" : !pool.length ? "สุ่มครบแล้ว" : connected ? "สุ่มและส่งลงจอ" : "สุ่มบนมือถือ"}
        </button>
        <div className="row">
          <label className="row grow">
            <input type="checkbox" checked={game.no_repeat} disabled={!!busy}
              onChange={e => update({ ...game, no_repeat: e.target.checked })} />ไม่ซ้ำ
          </label>
          <span className="muted">พร้อมสุ่ม {pool.length} / {names.length}</span>
        </div>
      </div>
      <fieldset className="card stack" disabled={!!busy} style={{ margin: 0, minWidth: 0 }}>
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
            <button className="secondary" disabled={!!busy} onClick={() => set_confirm_reset(false)}>ยกเลิก</button>
            <button className="danger" disabled={!!busy} onClick={() => store(true)}>ล้างประวัติ</button>
          </> : <button className="secondary" disabled={!!busy} onClick={() => set_confirm_reset(true)}>เริ่มใหม่</button>}
        </div>
        <ol reversed style={{ maxHeight: 180, overflowY: "auto", overflowWrap: "anywhere", margin: 0, paddingInlineStart: "3em" }}>
          {[...game.history].reverse().map((name, i) => <li key={game.history.length - i}>{name}</li>)}
        </ol>
      </div>}
    </div>
  );
}

const faces = ["time", "date", "weekday"] as const;
const labels = { time: "เวลา", date: "วันที่", weekday: "วันในสัปดาห์" };
const colors = { time: "#ffffff", date: "#59e6cf", weekday: gold };
const weekdays = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const short_days = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function read_clock(body?: Item["body"]) {
  function color(key: keyof typeof colors) {
    const value = body?.[`${key}_color`];
    return typeof value === "string" && /^#[a-f\d]{6}$/i.test(value) ? value : colors[key];
  }
  const date = body?.date === true, weekday = body?.weekday === true;
  return {
    time: body?.time !== false || !(date || weekday), date, weekday,
    time_color: color("time"), date_color: color("date"), weekday_color: color("weekday"),
    twelve: body?.twelve === true, seconds: body?.seconds === true, short_day: body?.short_day === true,
    date_format: body?.date_format === "thai" || body?.date_format === "year" ? body.date_format : "short",
  };
}

type Settings = ReturnType<typeof read_clock>;

function face_text(face: typeof faces[number], settings: Settings, now: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (face === "weekday") return (settings.short_day ? short_days : weekdays)[now.getDay()];
  if (face === "date") {
    if (settings.date_format === "thai") return `${now.getDate()} ${months[now.getMonth()]}`;
    const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}`;
    return settings.date_format === "year" ? `${date}/${now.getFullYear() + 543}` : date;
  }
  const hour = now.getHours();
  const time = `${pad(settings.twelve ? hour % 12 || 12 : hour)}:${pad(now.getMinutes())}`;
  const seconds = settings.seconds ? `:${pad(now.getSeconds())}` : "";
  return time + seconds + (settings.twelve ? (hour < 12 ? " AM" : " PM") : "");
}

async function play_clock(settings: Settings, width: Props["width"], signal: AbortSignal,
  preview: Props["preview"], send?: Props["send"]) {
  const enabled = faces.filter(face => settings[face]);
  const start = Date.now();
  let previous = "";
  while (!signal.aborted) {
    const now = new Date();
    const index = Math.floor(Math.max(0, now.getTime() - start) / 4000) % enabled.length;
    const face = enabled[index];
    const text = face_text(face, settings, now);
    if (!document.hidden && text !== previous) {
      const clip = await still(text, settings[`${face}_color`], width);
      if (signal.aborted) return;
      if (!document.hidden) {
        preview(clip);
        if (send) await send(clip);
        previous = text;
      }
    }
    // Re-read local time after every ACK; never enqueue missed seconds.
    await pause(1000 - Date.now() % 1000, signal);
  }
}

export function Clock(props: Props) {
  const { items, width, preview, send, connected, save, notice } = props;
  const { busy, run, stop } = useTask(props);
  const running = busy === "clock";
  const [settings, update] = useDraft(read_clock(room_body(items, "clock")), running);
  const count = faces.filter(face => settings[face]).length;

  useEffect(() => {
    if (running) return;
    const controller = new AbortController();
    void play_clock(settings, width, controller.signal, preview).catch(error => {
      if (!controller.signal.aborted) notice(message(error));
    });
    return () => controller.abort();
  }, [settings, width, running, preview, notice]);

  function store() {
    void run("save", async ({ controller }) => {
      await save({ kind: "clock", item_key, body: settings });
      if (!controller.signal.aborted) {
        update(settings, true);
        notice("บันทึกนาฬิกาแล้ว");
      }
    });
  }

  function start() {
    if (!connected) return;
    void run("clock", task => play_clock(settings, width, task.controller.signal, preview, send));
  }

  return (
    <div className="stack">
      <button className="primary" disabled={!running && (!!busy || !connected)} onClick={running ? stop : start}>
        {running ? "หยุดส่ง" : "เริ่มส่งลงจอ"}
      </button>
      <small className="muted">
        {connected ? "เปิดหน้านี้ไว้ขณะส่ง" : "เชื่อมต่อจอเพื่อเริ่มส่ง"}{count > 1 && " · สลับทุก 4 วินาที"}
      </small>
      <fieldset className="card stack" disabled={!!busy} style={{ margin: 0, minWidth: 0 }}>
        {faces.map(face => <div key={face} className="stack">
          <div className="row">
            <label className="row grow">
              <input type="checkbox" checked={settings[face]} disabled={settings[face] && count === 1}
                onChange={e => update({ ...settings, [face]: e.target.checked })} />{labels[face]}
            </label>
            <input type="color" className="icon" aria-label={`สี${labels[face]}`} disabled={!settings[face]}
              value={settings[`${face}_color`]} onChange={e => update({ ...settings, [`${face}_color`]: e.target.value })} />
          </div>
          {settings[face] && face === "time" && <div className="row">
            <select aria-label="รูปแบบเวลา" className="grow" value={settings.twelve ? "12" : "24"}
              onChange={e => update({ ...settings, twelve: e.target.value === "12" })}>
              <option value="24">24 ชั่วโมง</option>
              <option value="12">12 ชั่วโมง · AM/PM</option>
            </select>
            <label className="row"><input type="checkbox" checked={settings.seconds}
              onChange={e => update({ ...settings, seconds: e.target.checked })} />วินาที</label>
          </div>}
          {settings[face] && face === "date" && <select aria-label="รูปแบบวันที่" value={settings.date_format}
            onChange={e => update({ ...settings, date_format: e.target.value })}>
            <option value="short">วัน / เดือน</option>
            <option value="year">วัน / เดือน / พ.ศ.</option>
            <option value="thai">วัน เดือนย่อไทย</option>
          </select>}
          {settings[face] && face === "weekday" && <select aria-label="รูปแบบวัน" value={settings.short_day ? "short" : "full"}
            onChange={e => update({ ...settings, short_day: e.target.value === "short" })}>
            <option value="full">ชื่อเต็ม · จันทร์</option>
            <option value="short">ชื่อย่อ · จ.</option>
          </select>}
        </div>)}
        <button className="secondary" onClick={store}>บันทึกการตั้งค่า</button>
      </fieldset>
    </div>
  );
}
