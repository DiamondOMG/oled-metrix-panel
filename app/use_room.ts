"use client";

import { useMemo, useSyncExternalStore } from "react";
import { batch_size, is_change, is_record, is_snapshot, type Change, type Item } from "./room_types";

type Room = {
  room_tag: string;
  items: Item[];
  queue: Map<string, { revision: string; change: Change }>;
  expired?: boolean;
};

class RoomError extends Error {}
const stale = "ห้องเปลี่ยนแล้ว กรุณาตรวจสอบอีกครั้ง";
const expired = "กรุณาเข้าห้องเดิมอีกครั้งเพื่อซิงก์";
const initial = {
  ready: false, room_tag: "", online: false, syncing: false,
  pending: 0, error: "", items: [] as Item[],
};
let state = initial;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;

function publish(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function key_of(item: Change) {
  return `${item.kind}:${item.item_key}`;
}

// The last server snapshot and the durable edits together are the optimistic view.
function display(room?: Room) {
  const items = new Map(room?.items.map((item) => [key_of(item), item]));
  room?.queue.forEach(({ change }, key) => {
    if (change.body === null) items.delete(key);
    else items.set(key, { ...change, body: change.body });
  });
  publish({
    ready: true, room_tag: room && !room.expired ? room.room_tag : "",
    items: room?.expired ? [] : [...items.values()], pending: room?.queue.size ?? 0,
    ...(room?.expired && { error: expired }),
  });
}

let database: Promise<IDBDatabase> | undefined;
function open_db() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("panel-rooms", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cache");
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      db.onclose = () => { database = undefined; };
      resolve(db);
    };
  });
  return database;
}

// Always re-read under the transaction, including when acknowledging an old batch.
// Only a successful join can select a different room. Never store the room code.
async function cache(update?: (room?: Room) => Room | undefined, join_tag?: string) {
  const db = await open_db();
  return new Promise<Room | undefined>((resolve, reject) => {
    const tx = db.transaction("cache", update ? "readwrite" : "readonly");
    const store = tx.objectStore("cache");
    let room: Room | undefined;
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => {
      display(room);
      if (update) channel?.postMessage("refresh");
      resolve(room);
    };
    const active = store.get("active");
    active.onsuccess = () => {
      const tag = join_tag ?? active.result;
      const read = store.get(tag ?? "");
      read.onsuccess = () => {
        room = read.result;
        if (!update) return;
        try {
          room = update(room);
          if (room) {
            store.put(room, room.room_tag);
            if (join_tag) store.put(join_tag, "active");
          } else {
            store.delete(tag);
            store.delete("active");
          }
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    };
  });
}

function current(room: Room | undefined, tag: string) {
  if (!room || room.expired || room.room_tag !== tag) throw new RoomError(stale);
  return room;
}

async function request(body: object | null, tag?: string) {
  let response: Response;
  try {
    response = await fetch("/api/room", {
      method: body ? "POST" : "DELETE", credentials: "same-origin", cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: body ? { "Content-Type": "application/json" } : { "X-Room-Tag": tag ?? "" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    publish({ online: false });
    throw new RoomError("เชื่อมต่อไม่ได้ กรุณาลองใหม่");
  }
  publish({ online: true });
  if (response.status === 401 && tag) {
    await cache((room) => {
      const { queue } = current(room, tag);
      return queue.size ? { room_tag: tag, items: [], queue, expired: true } : undefined;
    });
    throw new RoomError(expired);
  }
  if (response.status === 429) throw new RoomError("เข้าห้องบ่อยเกินไป กรุณารอสักครู่");
  if (!response.ok) throw new RoomError("ซิงก์ไม่สำเร็จ กรุณาลองใหม่");
  const data: unknown = await response.json().catch(() => null);
  if (!is_record(data)) throw new RoomError("ข้อมูลจากเซิร์ฟเวอร์ไม่ถูกต้อง");
  return data;
}

async function snapshot(body: object, tag?: string) {
  const { room_tag, items } = await request(body, tag);
  if (typeof room_tag !== "string" || !/^[a-f0-9]{64}$/.test(room_tag) ||
      (tag && tag !== room_tag) || !is_snapshot(items)) throw new RoomError(stale);
  return { room_tag, items };
}

async function flush(tag: string, dirty_only = false) {
  let room = current(await cache(), tag);
  if (dirty_only && !room.queue.size) return;
  do {
    const batch = Array.from(room.queue.values()).slice(0, batch_size);
    const changes = batch.map(({ change }) => change);
    const { items } = await snapshot({ room_tag: tag, changes }, tag);
    room = current(await cache((stored) => {
      const { queue } = current(stored, tag);
      for (const { change, revision } of batch) {
        const key = key_of(change);
        if (queue.get(key)?.revision === revision) queue.delete(key);
      }
      return { room_tag: tag, items, queue };
    }), tag);
  } while (room.queue.size);
}

async function run(task: () => Promise<void>) {
  try {
    await task();
  } catch (error) {
    const message = error instanceof RoomError ? error.message : "เข้าถึงข้อมูลในเครื่องไม่ได้";
    publish({ error: message });
    throw new RoomError(message);
  }
}

// Web Locks serialize cookie changes and RPC batches across tabs, not just renders.
async function locked(name: string, task: () => Promise<void>) {
  await navigator.locks.request(name, task);
}

function network(task: () => Promise<void>) {
  return run(() => locked("panel-network", async () => {
    publish({ syncing: true });
    try {
      if (!navigator.onLine) throw new RoomError("กรุณาเชื่อมต่ออินเทอร์เน็ต");
      await task();
      publish({ error: "" });
    } finally {
      publish({ syncing: false });
    }
  }));
}

function join(code: string) {
  return network(async () => {
    const active = await cache();
    if (active && !active.expired) throw new RoomError("กรุณาออกจากห้องเดิมก่อน");
    const result = await snapshot({ code });
    await cache((room) => ({ ...result, queue: room?.queue ?? new Map() }), result.room_tag);
    await flush(result.room_tag, true);
  });
}

function leave(tag: string) {
  return network(() => locked("panel-edits", async () => {
    // No saves can slip between the final acknowledgement and logout.
    await flush(tag, true);
    const data = await request(null, tag);
    if (data.ok !== true) throw new RoomError("ออกจากห้องไม่สำเร็จ");
    await cache((room) => {
      if (current(room, tag).queue.size) throw new RoomError("ยังมีข้อมูลรอซิงก์");
      return undefined;
    });
  }));
}

function save(tag: string, change: Change) {
  return run(async () => {
    if (!is_change(change)) throw new RoomError("ข้อมูลไม่ถูกต้องหรือมีขนาดใหญ่เกินไป");
    const edit = { revision: crypto.randomUUID(), change: structuredClone(change) };
    await locked("panel-edits", async () => {
      await cache((room) => {
        const active = current(room, tag);
        active.queue.set(key_of(edit.change), edit);
        return active;
      });
    });
    if (navigator.onLine) schedule_push(tag);
  });
}

// Coalesce rapid saves while another batch holds the network lock.
const waiting = new Set<string>();
function schedule_push(tag: string) {
  if (waiting.has(tag)) return;
  waiting.add(tag);
  void network(async () => {
    waiting.delete(tag);
    if (tag === state.room_tag) await flush(tag, true);
  }).catch(() => waiting.delete(tag));
}

function refresh() {
  void run(async () => { await cache(); }).catch(() => {});
}

function resume() {
  publish({ online: navigator.onLine });
  void run(async () => {
    const room = await cache();
    if (room && !room.expired && navigator.onLine && !state.syncing) {
      await network(() => flush(room.room_tag));
    }
  }).catch(() => {});
}

function offline() { publish({ online: false }); }
function visible() { if (!document.hidden) resume(); }
let timer: number;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("panel-rooms");
      channel.onmessage = refresh;
    }
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", visible);
    timer = window.setInterval(visible, 30_000);
    resume();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    channel?.close();
    channel = undefined;
    window.clearInterval(timer);
    window.removeEventListener("online", resume);
    window.removeEventListener("offline", offline);
    window.removeEventListener("focus", resume);
    document.removeEventListener("visibilitychange", visible);
  };
}

function useRoom() {
  const { room_tag, ...view } = useSyncExternalStore(subscribe, () => state, () => initial);
  // Bind actions to the room that rendered the UI, even after another tab switches.
  const actions = useMemo(() => ({
    join,
    leave: () => leave(room_tag),
    save: (change: Change) => save(room_tag, change),
    sync: () => network(() => flush(room_tag)),
  }), [room_tag]);
  return { ...view, tag: room_tag, joined: !!room_tag, ...actions };
}

export { useRoom as use_room };
