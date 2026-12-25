import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  build_delete_slot_packet,
  build_image_packet,
  build_set_clock_mode_packet,
  build_set_time_packet,
  build_show_slot_packet,
} from '../app/ipixel_ble.ts';
import { encode_gif, read_gif } from '../app/gif_codec.ts';
import { builtin_scenes } from '../app/default_scenes.ts';
import { builtin_expressions } from '../app/default_expressions.ts';
import { can_pixel_render, render_pixel_text } from '../app/pixel_font.ts';
import { is_change, is_snapshot } from '../app/room_types.ts';

test('the five known GIFs keep their timing, payload and slot, then recall empty slot 6', () => {
  for (const [i, color] of ['red', 'green', 'white', 'yellow', 'blue'].entries()) {
    const data = new Uint8Array(readFileSync(`public/slot-playlist/count-${color}.gif`));
    const info = read_gif(data);
    assert.equal(info.width, 96);
    assert.equal(info.height, 16);
    assert.deepEqual(info.delays, [40, 40, 40, 40, 40]);
    const packet = build_image_packet(data, 'GIF', i + 1);
    assert.equal(packet[14], i + 1);
    assert.deepEqual(packet.subarray(15), data);
  }
  assert.deepEqual([...build_show_slot_packet(6)], [7, 0, 8, 128, 1, 0, 6]);
  assert.equal(build_image_packet(new Uint8Array([1]), 'PNG')[14], 0);
  assert.throws(() => build_image_packet(new Uint8Array(12289), 'GIF', 1));
});

test('GIF timing survives encoding and incomplete streams fail closed', () => {
  const pixels = new Uint8ClampedArray(96 * 16 * 4).fill(255);
  const gif = encode_gif([400, 15, 40].map(cs => ({ pixels, cs })));
  assert.deepEqual(read_gif(gif).delays, [400, 15, 40]);
  assert.throws(() => read_gif(gif.slice(0, -1)));
  assert.throws(() => encode_gif([{ pixels, cs: 65536 }]));
});

test('room writes allow Thai and deletions but not remote media or reserved slots', () => {
  const row = { kind: 'content', item_key: 'user-1', body: { name: 'กาแฟน้ำผึ้ง' } };
  assert.ok(is_snapshot([row]));
  assert.ok(is_change({ ...row, body: null }));
  assert.ok(!is_snapshot([{ ...row, body: null }]));
  assert.ok(!is_change({ ...row, body: { src: 'https://example.org/a.gif' } }));
  assert.ok(!is_change({ ...row, room_id: 'another' }));
  assert.ok(!is_change({ ...row, kind: 'slot', item_key: '6' }));
});

test('delete_slot and board clock packets match pypixelcolor protocol', () => {
  assert.deepEqual([...build_delete_slot_packet(3)], [7, 0, 2, 1, 1, 0, 3]);
  assert.throws(() => build_delete_slot_packet(0));
  const d = new Date(2026, 11, 25, 14, 30, 5); // Friday 2026-12-25 14:30:05
  assert.deepEqual([...build_set_time_packet(d)], [8, 0, 1, 0x80, 14, 30, 5, 0]);
  assert.deepEqual(
    [...build_set_clock_mode_packet({ style: 2, format_24: true, show_date: true, date: d })],
    [11, 0, 6, 1, 2, 1, 1, 26, 12, 25, 5],
  );
  assert.throws(() => build_set_clock_mode_packet({ style: 9, format_24: true, show_date: true, date: d }));
});

test('pixel Thai font renders crisp 1-bit glyphs with upper/lower vowels and tone marks', () => {
  for (const word of ['กำลังชง', 'น้ำผึ้ง', 'ได้แล้วจ้า', 'ปั่นจักรยาน', 'ปู๊นๆ 99']) {
    assert.ok(can_pixel_render(word));
    const { width, mask } = render_pixel_text(word);
    assert.ok(width > 0 && mask.length === width * 16);
    assert.ok(mask.every(v => v === 0 || v === 1));
    assert.ok(mask.some(v => v === 1));
  }
});

test('builtin animated scenes and expressions fit 12 KiB for both 96px and 48px panels', () => {
  for (const width of [96, 48]) {
    const all = [
      ...builtin_scenes(width, encode_gif, render_pixel_text),
      ...builtin_expressions(width, encode_gif),
    ];
    assert.equal(all.length, 26);
    for (const scene of all) {
      const b64 = scene.src.replace(/^data:image\/gif;base64,/, '');
      const bytes = Uint8Array.from(Buffer.from(b64, 'base64'));
      assert.ok(bytes.length <= 12 * 1024, `${scene.id} (${width}px) is ${bytes.length} B`);
      const info = read_gif(bytes);
      assert.equal(info.width, 96);
      assert.equal(info.height, 16);
      assert.ok(info.delays.length > 1);
    }
  }
});
