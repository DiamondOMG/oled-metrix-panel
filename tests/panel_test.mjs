import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build_image_packet, build_show_slot_packet } from '../app/ipixel_ble.ts';
import { encode_gif, read_gif } from '../app/gif_codec.ts';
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
