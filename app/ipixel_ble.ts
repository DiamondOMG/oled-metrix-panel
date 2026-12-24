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

// pypixelcolor send_image: first window, no saved slot.
export function build_image_packet(bytes: Uint8Array, format: "PNG" | "GIF") {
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
  packet.set(bytes, 15);
  return packet;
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
  let finish_ack: ((error?: Error) => void) | undefined;
  const on_notify = () => {
    const value = notify?.value;
    // 0 and 1 only acknowledge a window; 3 acknowledges the entire image.
    if (value && value.byteLength >= 5 && value.getUint8(0) === 5 && value.getUint8(4) === 3) {
      finish_ack?.();
    }
  };
  const close = () => {
    signal.removeEventListener("abort", close);
    device.removeEventListener("gattserverdisconnected", handle_disconnect);
    notify?.removeEventListener("characteristicvaluechanged", on_notify);
    finish_ack?.(new Error("การเชื่อมต่อจอหลุดระหว่างส่งภาพ"));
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

    return {
      name: device.name ?? "จอ LED Matrix",
      async send_image(bytes: Uint8Array, format: "PNG" | "GIF") {
        if (!gatt.connected) throw new Error("ยังไม่ได้เชื่อมต่อจอ");
        if (finish_ack) throw new Error("กำลังส่งภาพอยู่");
        const packet = build_image_packet(bytes, format);
        const { promise: ack, resolve } = Promise.withResolvers<Error | undefined>();
        finish_ack = resolve;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          for (let offset = 0; offset < packet.length; offset += chunk_size) {
            await write(packet.subarray(offset, offset + chunk_size));
          }
          timer = setTimeout(() => resolve(new Error(`จอไม่ตอบรับไฟล์ ${format} ภายใน 8 วินาที`)), ack_timeout_ms);
          const error = await ack;
          if (error) throw error;
        } catch (error) {
          // The panel might still be waiting for bytes; don't reuse a partial transfer.
          handle_disconnect();
          throw error;
        } finally {
          clearTimeout(timer);
          finish_ack = undefined;
        }
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
