const cache_prefix = "pixel-home:offline:";
const index_cache = `${cache_prefix}index`;
const shell_prefix = `${cache_prefix}shell:`;
const assets = new Set([
  "/manifest.webmanifest",
  "/panel-192.png",
  "/panel-512.png",
  "/rainbow-comet.gif",
  "/slot-playlist/count-all-loop.gif",
  "/slot-playlist/count-blue.gif",
  "/slot-playlist/count-green.gif",
  "/slot-playlist/count-red.gif",
  "/slot-playlist/count-white.gif",
  "/slot-playlist/count-yellow.gif",
]);
const fonts = new Set(["/thai.woff2", "/thai_round.woff2"]);
const types = {
  js: /^(application|text)\/(java|ecma)script$/i,
  css: /^text\/css$/i,
  webmanifest: /^application\/(manifest\+json|json)$/i,
  gif: /^image\/gif$/i,
  png: /^image\/png$/i,
  woff2: /^(font\/woff2|application\/(font-woff2|octet-stream))$/i,
};

function is_static(url) {
  return url.origin === self.location.origin &&
    /^\/_next\/static\/(chunks|css|media)\/[\w./~@%-]+\.(js|css|woff2)$/.test(url.pathname) &&
    (!url.search || /^\?dpl=[\w.-]+$/.test(url.search));
}

// Only populate Cache Storage from anonymous requests, never from a client's
// navigation, RSC payload, or authenticated fetch.
async function download(path, type) {
  const response = await fetch(path, {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  const mime = response.headers.get("content-type")?.split(";")[0].trim();
  if (response.status !== 200 || !type.test(mime) ||
      /\b(private|no-store)\b/i.test(response.headers.get("cache-control")) ||
      /(^|,\s*)(cookie|authorization|\*)(\s*,|$)/i.test(response.headers.get("vary"))) {
    throw new Error(`Pixel Home: not a public shell resource: ${path}`);
  }
  return response;
}

async function current_name() {
  const index = await caches.open(index_cache);
  const name = await (await index.match("/"))?.text();
  return name?.startsWith(shell_prefix) ? name : null;
}

async function refresh_shell() {
  const page = await download("/", /^text\/html$/i);
  const html = await page.clone().text();
  const previous = await current_name();
  if (previous) {
    const cached = await caches.match("/", { cacheName: previous, ignoreVary: true });
    if (cached && await cached.text() === html) return;
  }

  // The first page load predates worker control. Discover its production
  // chunks and preloads from the same HTML that will be served offline.
  const paths = new Set([...assets, ...fonts]);
  for (const [, value] of html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
    const url = new URL(value, self.location.origin);
    if (is_static(url)) paths.add(url.pathname + url.search);
  }
  if (![...paths].some((path) => path.split("?")[0].endsWith(".js"))) {
    throw new Error("Pixel Home: missing Next.js scripts");
  }

  const name = shell_prefix + crypto.randomUUID();
  const cache = await caches.open(name);
  async function store(path) {
    const ext = path.split("?")[0].split(".").pop();
    const response = await download(path, types[ext]);
    if (ext === "css") {
      const css = await response.clone().text();
      for (const [, value] of css.matchAll(/url\(\s*["']?([^"'()\s]+)["']?\s*\)/gi)) {
        const url = new URL(value, response.url);
        if (is_static(url) && url.pathname.endsWith(".woff2")) paths.add(url.pathname + url.search);
      }
    }
    await cache.put(path, response);
  }

  // Publish one pointer only after every required response has been stored.
  try {
    const styles = [...paths].filter((path) => path.split("?")[0].endsWith(".css"));
    await Promise.all(styles.map(store));
    await Promise.all([...paths].filter((path) => !styles.includes(path)).map(store));

    await cache.put("/", page);
    const index = await caches.open(index_cache);
    await index.put("/", new Response(name));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  if (previous) await caches.delete(previous);
}

let refreshing;
function update_shell() {
  refreshing ??= refresh_shell().finally(() => { refreshing = undefined; });
  return refreshing;
}

self.addEventListener("install", (event) => {
  // Leave updates waiting for existing tabs; only one worker writes the index.
  if (!self.registration.active) event.waitUntil(update_shell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

async function offline_copy(request) {
  const name = await current_name();
  if (name) return caches.match(request.url, { cacheName: name, ignoreVary: true });
}

async function network_first(request, network) {
  try {
    const response = await network;
    if (response.status < 500) return response;
    return (await offline_copy(request)) || response;
  } catch {
    return (await offline_copy(request)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("authorization") || request.headers.has("range") ||
      request.headers.has("rsc") || request.headers.has("next-action")) return;

  if (request.mode === "navigate") {
    if (url.pathname !== "/" || url.search) return;
    const network = fetch(request, { cache: "no-store" });
    event.respondWith(network_first(request, network));
    event.waitUntil(network.then((response) => {
      if (response.ok && !response.redirected) return update_shell();
    }, () => {}).catch((error) => console.warn("Pixel Home: shell update failed", error)));
  } else if (is_static(url)) {
    event.respondWith(offline_copy(request).then((hit) => hit || fetch(request)));
  } else if (!url.search && (assets.has(url.pathname) || fonts.has(url.pathname))) {
    event.respondWith(network_first(request, fetch(request)));
  }
});
