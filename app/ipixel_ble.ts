const service_uuid = "000000fa-0000-1000-8000-00805f9b34fb";
const write_uuid = "0000fa02-0000-1000-8000-00805f9b34fb";
const notify_uuid = "0000fa03-0000-1000-8000-00805f9b34fb";
// Stay within the default ATT MTU; Web Bluetooth doesn't expose the negotiated MTU.
const chunk_size = 20;
const ack_timeout_ms = 8000;

interface Gatt_characteristic extends EventTarget {
  value?: DataView;
  properties: { write: boolean; writeWithoutResponse: boolean };
  startNotifications(): Promise<Gatt_characteristic>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  writeValueWithoutResponse(value: BufferSource): Promise<void>;
}

interface Gatt_server {
  connected: boolean;
  connect(): Promise<Gatt_server>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<{
    getCharacteristic(uuid: string): Promise<Gatt_characteristic>;
  }>;
}

interface Ble_device extends EventTarget {
  name?: string;
  gatt?: Gatt_server;
}

interface Web_bluetooth {
  requestDevice(options: {
    filters: { namePrefix: string }[];
    optionalServices: string[];
  }): Promise<Ble_device>;
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// pypixelcolor send_image: first window; slot 0 is temporary display.
export function build_image_packet(bytes: Uint8Array, format: "PNG" | "GIF", save_slot = 0) {
  if (save_slot !== 0) validate_slot(save_slot);
  if (!bytes.length || bytes.length > 12 * 1024) {
    throw new Error("หน้าเทสรองรับไฟล์ภาพขนาดไม่เกิน 12 KiB");
  }
  const packet = new Uint8Array(15 + bytes.length);
  const view = new DataView(packet.buffer);
  view.setUint16(0, packet.length, true);
  packet[2] = format === "GIF" ? 0x03 : 0x02;
  view.setUint32(5, bytes.length, true);
  view.setUint32(9, crc32(bytes), true);
  packet[13] = format === "GIF" ? 0x02 : 0x00;
  packet[14] = save_slot;
  packet.set(bytes, 15);
  return packet;
}

function validate_slot(slot: number) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 255) {
    throw new Error("เลข Slot ต้องเป็นจำนวนเต็ม 1–255");
  }
}

export function build_show_slot_packet(slot: number) {
  validate_slot(slot);
  return Uint8Array.of(0x07, 0x00, 0x08, 0x80, 0x01, 0x00, slot);
}

export function build_delete_slot_packet(slot: number) {
  validate_slot(slot);
  return Uint8Array.of(0x07, 0x00, 0x02, 0x01, 0x01, 0x00, slot);
}

export type ClockModeOptions = {
  style: number;
  format_24: boolean;
  show_date: boolean;
  date?: Date;
};

export function build_set_time_packet(date: Date = new Date()) {
  return Uint8Array.of(
    0x08, 0x00, 0x01, 0x80,
    date.getHours() & 0xff,
    date.getMinutes() & 0xff,
    date.getSeconds() & 0xff,
    0x00,
  );
}

export function build_set_clock_mode_packet({ style, format_24, show_date, date = new Date() }: ClockModeOptions) {
  if (!Number.isInteger(style) || style < 0 || style > 8) {
    throw new Error("รูปแบบนาฬิกาต้องเป็น 0–8");
  }
  const year = date.getFullYear() % 100;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const day_of_week = date.getDay() || 7; // 1 = Monday .. 7 = Sunday
  return Uint8Array.of(
    11, 0, 6, 1,
    style & 0xff,
    format_24 ? 1 : 0,
    show_date ? 1 : 0,
    year & 0xff,
    month & 0xff,
    day & 0xff,
    day_of_week & 0xff,
  );
}

export async function connect_panel(signal: AbortSignal, on_disconnect: () => void) {
  if (!window.isSecureContext) throw new Error("เปิดหน้านี้ผ่าน HTTPS เพื่อใช้ Bluetooth");
  const bluetooth = (navigator as Navigator & { bluetooth?: Web_bluetooth }).bluetooth;
  if (!bluetooth) throw new Error("เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth ให้เปิดใน Chrome บน Android");

  const device = await bluetooth.requestDevice({
    filters: [{ namePrefix: "LED_BLE" }],
    optionalServices: [service_uuid],
  });
  signal.throwIfAborted();
  const gatt = device.gatt;
  if (!gatt) throw new Error("อุปกรณ์นี้ไม่มีบริการ Bluetooth GATT");

  let notify: Gatt_characteristic | undefined;
  let pending_ack: { final_only: boolean; resolve: (error?: Error) => void } | undefined;
  const on_notify = () => {
    const value = notify?.value;
    if (!pending_ack || !value || value.byteLength < 5 || value.getUint8(0) !== 5) return;
    const code = value.getUint8(4);
    // show_slot uses the window ACK; image uploads still require the final ACK.
    if (code === 3 || (!pending_ack.final_only && (code === 0 || code === 1))) {
      pending_ack.resolve();
    }
  };
  const close = () => {
    signal.removeEventListener("abort", close);
    device.removeEventListener("gattserverdisconnected", handle_disconnect);
    notify?.removeEventListener("characteristicvaluechanged", on_notify);
    pending_ack?.resolve(new Error("การเชื่อมต่อจอหลุดระหว่างส่งข้อมูล"));
    if (gatt.connected) gatt.disconnect();
  };
  function handle_disconnect() {
    close();
    on_disconnect();
  }

  signal.addEventListener("abort", close, { once: true });
  device.addEventListener("gattserverdisconnected", handle_disconnect);
  try {
    await gatt.connect();
    signal.throwIfAborted();
    const service = await gatt.getPrimaryService(service_uuid);
    const writer = await service.getCharacteristic(write_uuid);
    const write = writer.properties.write
      ? writer.writeValueWithResponse.bind(writer)
      : writer.properties.writeWithoutResponse
        ? writer.writeValueWithoutResponse.bind(writer)
        : null;
    if (!write) throw new Error("จอนี้ไม่รองรับการเขียนข้อมูลภาพผ่าน BLE");
    notify = await service.getCharacteristic(notify_uuid);
    signal.throwIfAborted();
    notify.addEventListener("characteristicvaluechanged", on_notify);
    await notify.startNotifications();
    signal.throwIfAborted();
    if (!gatt.connected) throw new Error("การเชื่อมต่อจอหลุดระหว่างเปิดรับการตอบกลับ");

    let sending = false;
    const send_packet = async (packet: Uint8Array<ArrayBuffer>, label: string, ack_mode: "final" | "window" | "none") => {
      if (!gatt.connected) throw new Error("ยังไม่ได้เชื่อมต่อจอ");
      if (sending) throw new Error("กำลังส่งข้อมูลอยู่");
      sending = true;
      const ack = ack_mode === "none" ? undefined : Promise.withResolvers<Error | undefined>();
      if (ack) pending_ack = { final_only: ack_mode === "final", resolve: ack.resolve };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        for (let offset = 0; offset < packet.length; offset += chunk_size) {
          await write(packet.subarray(offset, offset + chunk_size));
        }
        if (!ack) return;
        timer = setTimeout(() => ack.resolve(new Error(`จอไม่ตอบรับ${label} ภายใน 8 วินาที`)), ack_timeout_ms);
        const error = await ack.promise;
        if (error) throw error;
      } catch (error) {
        // Don't reuse a connection that may still have a partial transfer or a late ACK.
        handle_disconnect();
        throw error;
      } finally {
        clearTimeout(timer);
        pending_ack = undefined;
        sending = false;
      }
    };

    return {
      name: device.name ?? "จอ LED Matrix",
      send_image(bytes: Uint8Array, format: "PNG" | "GIF", save_slot = 0) {
        const label = save_slot ? `ไฟล์ ${format} สำหรับ Slot ${save_slot}` : `ไฟล์ ${format}`;
        return send_packet(build_image_packet(bytes, format, save_slot), label, "final");
      },
      show_slot(slot: number) {
        return send_packet(build_show_slot_packet(slot), `คำสั่งเรียก Slot ${slot}`, "window");
      },
      delete_slot(slot: number) {
        return send_packet(build_delete_slot_packet(slot), `คำสั่งลบ Slot ${slot}`, "window");
      },
      async set_clock_mode(options: ClockModeOptions) {
        const now = options.date ?? new Date();
        // Sync board RTC first (same opcode as device_info, does not emit 0x05 ACK).
        await send_packet(build_set_time_packet(now), "คำสั่งตั้งเวลาบอร์ด", "none");
        await new Promise<void>(resolve => setTimeout(resolve, 80));
        return send_packet(build_set_clock_mode_packet({ ...options, date: now }), "คำสั่งเปิดโหมดนาฬิกาบอร์ด", "window");
      },
      resume_playlist() {
        // pypixelcolor PR #93: exit the current display mode without an application ACK.
        return send_packet(Uint8Array.of(0x04, 0x00, 0x01, 0x01), "คำสั่งกลับไปวน Playlist", "none");
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
