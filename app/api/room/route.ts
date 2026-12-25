import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { batch_size, is_change, is_record, is_snapshot } from "../../room_types";

const cookie_name = "__Host-panel_room";
const lifetime = 365 * 24 * 3600;
const cookie_options = { httpOnly: true, secure: true, sameSite: "strict", path: "/" } as const;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const max_bytes = 1024 * 1024;

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(status: number) {
  return reply({ error: status === 401 ? "session" : status === 429 ? "rate_limit" :
    status >= 500 ? "unavailable" : "invalid_request" }, status);
}

function same_origin(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  return (!site || site === "same-origin") && request.headers.get("origin") === request.nextUrl.origin;
}

// Best effort per process. The ingress must overwrite forwarded client addresses.
const attempts = new Map<string, number>();
let window_end = 0;
let total = 0;
function allow_join(request: NextRequest) {
  const now = Date.now();
  if (now >= window_end) {
    attempts.clear();
    total = 0;
    window_end = now + 60_000;
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const count = attempts.get(ip) ?? 0;
  if (count >= 10 || total >= 300) return false;
  attempts.set(ip, count + 1);
  total++;
  return true;
}

async function read_body(request: NextRequest): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > max_bytes) return failure(413);
  const reader = request.body?.getReader();
  if (!reader) return request.method === "DELETE" ? null : failure(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max_bytes) {
        void reader.cancel().catch(() => {});
        return failure(413);
      }
      chunks.push(value);
    }
    if (request.method === "DELETE") return size === 0 ? null : failure(400);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    return failure(400);
  }
}

function mac(value: string) {
  const secret = process.env.PANEL_ROOM_SECRET;
  if (!secret) throw new Error("Missing configuration");
  return createHmac("sha256", secret).update(value).digest("hex");
}

function room_tag(id: string) {
  return mac(`tag\n${id}`);
}

function session_id(request: NextRequest) {
  const value = request.cookies.get(cookie_name)?.value ?? "";
  const [id, expiry, signature, extra] = value.split(".");
  if (extra !== undefined || !uuid.test(id) || !/^\d{10}$/.test(expiry) ||
      Number(expiry) <= Date.now() / 1000 || !/^[a-f0-9]{64}$/.test(signature)) return;
  const expected = mac(`session\n${id}.${expiry}`);
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return id;
}

async function rpc(name: "panel_join" | "panel_sync", params: object): Promise<unknown> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Missing configuration");
  const response = await fetch(new URL(`/rest/v1/rpc/${name}`, url), {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!response.ok) throw new Error("RPC failed");
  return response.json();
}

export async function POST(request: NextRequest) {
  if (!same_origin(request)) return failure(403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return failure(415);
  }
  const body = await read_body(request);
  if (body instanceof NextResponse) return body;
  if (!is_record(body)) return failure(400);
  try {
    let id: string;
    let changes: unknown[] = [];
    const joining = "code" in body;
    if (joining) {
      if (!allow_join(request)) return failure(429);
      const code = body.code;
      if (Object.keys(body).length !== 1 || typeof code !== "string" || !code.trim() ||
          code.length > 128 || /[\r\n\0]/.test(code) || !code.isWellFormed()) return failure(400);
      const result = await rpc("panel_join", { p_code_hash: mac(code) });
      if (typeof result !== "string" || !uuid.test(result)) return failure(502);
      id = result;
    } else {
      const session = session_id(request);
      if (!session || body.room_tag !== room_tag(session)) return failure(401);
      if (Object.keys(body).length !== 2 || !Array.isArray(body.changes) ||
          body.changes.length > batch_size || !body.changes.every(is_change)) return failure(400);
      id = session;
      changes = body.changes;
    }
    const items = await rpc("panel_sync", { p_room_id: id, p_changes: changes });
    if (!is_snapshot(items)) return failure(502);
    const response = reply({ room_tag: room_tag(id), items });
    if (joining) {
      const payload = `${id}.${Math.floor(Date.now() / 1000) + lifetime}`;
      const signature = mac(`session\n${payload}`);
      response.cookies.set(cookie_name, `${payload}.${signature}`, { ...cookie_options, maxAge: lifetime });
    }
    return response;
  } catch {
    return failure(502);
  }
}

export async function DELETE(request: NextRequest) {
  if (!same_origin(request)) return failure(403);
  const body = await read_body(request);
  if (body instanceof NextResponse) return body;
  try {
    const tag = request.headers.get("x-room-tag");
    const id = session_id(request);
    if (tag && id && tag !== room_tag(id)) return failure(401);
    const response = reply({ ok: true });
    response.cookies.set(cookie_name, "", { ...cookie_options, maxAge: 0 });
    return response;
  } catch {
    return failure(502);
  }
}
