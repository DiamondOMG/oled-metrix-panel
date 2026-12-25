export type Item = {
  kind: "content" | "playlist" | "orders" | "clock" | "game" | "slot";
  item_key: string;
  body: Record<string, unknown>;
};

export type Change = Omit<Item, "body"> & { body: Record<string, unknown> | null };

// 16 × 48 KiB plus keys and envelope fit in the route's 1 MiB limit.
export const batch_size = 16;
const kinds: Item["kind"][] = ["content", "playlist", "orders", "clock", "game", "slot"];
const encoder = new TextEncoder();

export function is_record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

function valid_text(text: string) {
  return !text.includes("\0") && !/[\uD800-\uDFFF]/u.test(text);
}

function valid_value(value: unknown, content: boolean, depth = 0): boolean {
  if (depth > 20) return false;
  if (typeof value === "string") {
    if (!valid_text(value)) return false;
    if (/^data:/i.test(value)) {
      return content && value.length <= 30 * 1024 &&
        /^data:image\/(?:png|gif|jpeg|webp|bmp);base64,[a-z0-9+/]+={0,2}$/i.test(value);
    }
    // Only local paths and plain text, never remote or executable URLs.
    return !/^[\x01-\x20]*(?:[a-z][a-z\d+.-]*:|[/\\]{2})/i.test(value.replace(/[\t\r\n]/g, "").trimStart());
  }
  if (Array.isArray(value)) return value.every((v) => valid_value(v, content, depth + 1));
  if (is_record(value)) {
    return Object.entries(value).every(([k, v]) => valid_text(k) && valid_value(v, content, depth + 1));
  }
  return value === null || typeof value === "boolean" || Number.isFinite(value);
}

export function is_change(value: unknown): value is Change {
  if (!is_record(value) || Object.keys(value).length !== 3) return false;
  const { kind, item_key, body } = value;
  if (!kinds.some((k) => kind === k) || typeof item_key !== "string" || !item_key.trim() ||
      !valid_text(item_key) || [...item_key].length > 100) return false;
  if (kind === "slot" && !/^[1-5]$/.test(item_key)) return false;
  return body === null || (is_record(body) && valid_value(body, kind === "content") &&
    encoder.encode(JSON.stringify(body)).length <= 48 * 1024);
}

export function is_snapshot(value: unknown): value is Item[] {
  return Array.isArray(value) && value.every((item) => is_change(item) && item.body !== null);
}
