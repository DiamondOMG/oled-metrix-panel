export const panel_width = 96;
export const panel_height = 16;
export const byte_limit = 12 * 1024;

// Even a solid full frame needs 55 LZW strings, clear/end codes and 21 bytes
// of framing. Bound work before decoding source frames or expanding repeats.
export const gif_overhead = 13 + 256 * 3 + 19 + 1; // header, palette, loop, trailer
export const frame_limit = Math.floor((byte_limit - gif_overhead) / 86);

export type Frame = { pixels: Uint8ClampedArray; cs: number };

function invalid(): never {
  throw new Error("ไฟล์ GIF ไม่ถูกต้องหรือข้อมูลไม่ครบ");
}

// Browsers can display truncated GIFs. Check code validity and exact pixel
// count without expanding the strings; ImageDecoder handles actual compositing.
function check_codes(byte: () => number, bits: number, colors: number, pixels: number) {
  if (bits < 2 || bits > 8) invalid();
  const clear = 1 << bits;
  const lengths = new Uint16Array(4096);
  lengths.fill(1, 0, Math.min(colors, clear));
  let size = bits + 1;
  let next = clear + 2;
  let previous = 0;
  let remaining = 0;
  let first = true;
  let buffer = 0;
  let available = 0;
  while (true) {
    while (available < size) {
      if (!remaining) remaining = byte(); // sub-block length, zero terminates the stream
      if (!remaining) invalid();
      remaining--;
      buffer |= byte() << available;
      available += 8;
    }
    const code = buffer & ((1 << size) - 1);
    buffer >>>= size;
    available -= size;
    if (first && code !== clear) invalid();
    first = false;
    if (code === clear) {
      size = bits + 1;
      next = clear + 2;
      previous = 0;
    } else if (code === clear + 1) {
      if (pixels !== 0 || remaining || byte() !== 0) invalid();
      return;
    } else {
      if (code > next || (code === next && !previous)) invalid();
      if (previous && next < 4096) {
        lengths[next++] = previous + 1;
        if (next === 1 << size && size < 12) size++;
      }
      previous = lengths[code];
      pixels -= previous;
      if (!previous || pixels < 0) invalid();
    }
  }
}

/** GIF delays are centiseconds. Keep explicit 10 ms delays even where Chrome
 * substitutes 100 ms; use 100 ms only for missing/zero delays. */
export function read_gif(bytes: Uint8Array) {
  let pos = 0;
  function take(length: number) {
    const start = pos;
    pos += length;
    if (pos > bytes.length) invalid();
    return bytes.subarray(start, pos);
  }
  function byte() {
    if (pos >= bytes.length) invalid();
    return bytes[pos++];
  }
  function word() {
    const pair = take(2);
    return pair[0] | (pair[1] << 8);
  }
  function palette(flags: number) {
    if (!(flags & 128)) return 0;
    const count = 2 << (flags & 7);
    take(3 * count);
    return count;
  }


  if (!/^GIF8[79]a$/.test(String.fromCharCode(...take(6)))) invalid();
  const width = word();
  const height = word();
  if (!width || !height) invalid();
  const flags = byte();
  take(2);
  const global_colors = palette(flags);
  const delays: number[] = [];
  let delay = 0;
  while (true) {
    const marker = byte();
    if (marker === 0x3b) {
      if (!delays.length || pos !== bytes.length) invalid();
      return { width, height, delays };
    }
    if (marker === 0x21) {
      const label = byte();
      if (label === 0xf9) {
        if (byte() !== 4 || ((byte() >> 2) & 7) > 3) invalid();
        delay = word();
        take(1);
        if (byte() !== 0) invalid();
      } else {
        if (label !== 0xff && label !== 0xfe) invalid();
        for (let length = byte(); length; length = byte()) take(length);
      }
      continue;
    }
    if (marker !== 0x2c) invalid();
    const x = word();
    const y = word();
    const w = word();
    const h = word();
    if (!w || !h || x + w > width || y + h > height) invalid();
    if (delays.length >= frame_limit) throw new Error("จำนวนเฟรมมากเกินสำหรับ GIF ขนาด 12 KiB");
    const colors = palette(byte()) || global_colors;
    if (!colors) invalid();
    const bits = byte();
    check_codes(byte, bits, colors, w * h);
    delays.push(delay || 10);
    delay = 0;
  }
}

function rgb(pixels: Uint8ClampedArray, i: number) {
  return (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
}

// Preserve exact colors (including across clips) when possible. Otherwise
// quantize to an RGB332 cube, always with background black at index zero.
function make_palette(frames: Frame[]) {
  const colors = new Map([[0, 0]]);
  for (const { pixels } of frames) {
    for (let i = 0; i < pixels.length; i += 4) {
      const color = rgb(pixels, i);
      if (!colors.has(color)) colors.set(color, colors.size);
      if (colors.size > 256) {
        const table = Array.from({ length: 256 }, (_, n) =>
          (Math.round((n >> 5) * 255 / 7) << 16) |
          (Math.round(((n >> 2) & 7) * 255 / 7) << 8) | ((n & 3) * 85));
        return { table, index: (c: number) => ((c >> 16) & 224) | ((c >> 11) & 28) | (c >> 6 & 3) };
      }
    }
  }
  return { table: Array.from(colors.keys()), index: (c: number) => colors.get(c)! };
}

// With 1536 pixels the dictionary cannot fill (4096 codes). GIF packs LSB
// first; the decoder adds a dictionary entry one output code behind us.
function compress(pixels: Uint8ClampedArray, index: (color: number) => number) {
  const output: number[] = [];
  const dictionary = new Map<number, number>();
  let size = 9;
  let buffer = 0;
  let pending = 0;
  function emit(code: number) {
    buffer |= code << pending;
    pending += size;
    while (pending >= 8) {
      output.push(buffer & 255);
      buffer >>>= 8;
      pending -= 8;
    }
    if (258 + dictionary.size === 1 << size) size++;
  }
  emit(256);
  let prefix = index(rgb(pixels, 0));
  for (let i = 4; i < pixels.length; i += 4) {
    const pixel = index(rgb(pixels, i));
    const key = (prefix << 8) | pixel;
    const match = dictionary.get(key);
    if (match !== undefined) {
      prefix = match;
    } else {
      emit(prefix);
      dictionary.set(key, 258 + dictionary.size);
      prefix = pixel;
    }
  }
  emit(prefix);
  emit(257);
  if (pending) output.push(buffer);
  return output;
}

/** Match the bundled panel files: opaque full frames, disposal 2, global
 * 256-color table, 8-bit LZW minimum. Caller checks size before publishing. */
export function encode_gif(frames: Frame[]) {
  if (!frames.length || frames.length > frame_limit) invalid();
  const { table, index } = make_palette(frames);
  const out = [71, 73, 70, 56, 57, 97, panel_width, 0, panel_height, 0, 0x87, 0, 0];
  for (let i = 0; i < 256; i++) {
    const color = table[i] || 0;
    out.push(color >> 16, (color >> 8) & 255, color & 255);
  }
  out.push(0x21, 0xff, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  for (const { pixels, cs } of frames) {
    if (pixels.length !== panel_width * panel_height * 4 || !Number.isInteger(cs) || cs < 1 || cs > 65535) invalid();
    out.push(0x21, 0xf9, 4, 8, cs & 255, cs >> 8, 0, 0);
    out.push(0x2c, 0, 0, 0, 0, panel_width, 0, panel_height, 0, 0, 8);
    const data = compress(pixels, index);
    for (let i = 0; i < data.length; i += 255) {
      const block = data.slice(i, i + 255);
      out.push(block.length, ...block);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
