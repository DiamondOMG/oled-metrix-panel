// Exercise the actual service worker against the production build, without a server or live credentials.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const origin = 'https://pixel.test';
const resolve = path => new URL(path, origin).href;
const types = { js:'text/javascript', css:'text/css', png:'image/png', gif:'image/gif', woff2:'font/woff2', webmanifest:'application/manifest+json' };

test('precache built app and fonts, reload offline, leave room API and /test alone', async () => {
  const events = {};
  const storage = new Map();
  const caches = {
    async open(name) {
      if (!storage.has(name)) {
        const rows = new Map();
        storage.set(name, { async put(key, value) { rows.set(resolve(key),value); }, async match(key) { return rows.get(resolve(key))?.clone(); } });
      }
      return storage.get(name);
    },
    async match(key, options) { return storage.get(options.cacheName)?.match(key); },
    async delete(name) { return storage.delete(name); },
  };
  let offline = false;
  const self = { location: { origin }, registration: {}, addEventListener(name, handler) { events[name] = handler; } };
  const fetch = async (path, options) => {
    if (offline) throw new Error('offline');
    assert.equal(options.credentials, 'omit');
    const url = new URL(path, origin);
    const name = url.pathname;
    const file = name === '/' ? '.next/server/app/index.html' : name === '/manifest.webmanifest' ? '.next/server/app/manifest.webmanifest.body' :
      name.startsWith('/_next/') ? name.replace('/_next/', '.next/') : 'public' + name;
    const mime = name === '/' ? 'text/html' : types[name.split('.').at(-1)];
    const res = new Response(readFileSync(file), { headers: { 'Content-Type': mime } });
    Object.defineProperty(res, 'url', { value: url.href });
    return res;
  };
  runInNewContext(readFileSync('public/sw.js','utf8'), { caches, self, URL, Response, crypto, fetch, console });
  let installed;
  events.install({ waitUntil(promise) { installed = promise; } });
  await installed;
  offline = true;
  async function load(path, mode = 'cors') {
    let response;
    events.fetch({ request: { mode, method: 'GET', headers: new Headers(), url: resolve(path) }, respondWith(p) { response = p; }, waitUntil() {} });
    return response;
  }
  const html = await (await load('/', 'navigate')).text();
  const scripts = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^" ]+\.(?:js|css))"/g)].map(m => m[1]);
  assert.ok(scripts.length > 1);
  for (const path of [...scripts, '/panel-512.png', '/manifest.webmanifest', '/thai.woff2', '/thai_round.woff2', '/slot-playlist/count-white.gif']) {
    assert.equal((await load(path))?.status, 200, path);
  }
  assert.equal(await load('/api/room'), undefined);
  assert.equal(await load('/test', 'navigate'), undefined);
  assert.equal(await load('https://other.test/panel-512.png'), undefined);
});
