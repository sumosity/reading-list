// VERSIONとFILESは tools/stamp.py が配信ファイルの中身から計算して書き込む
const VERSION = "01d98232bcef";
const FILES = {
  "app.js": "e39e9cc120b79c0d",
  "core.js": "3d5a0d8ee4532337",
  "icons/apple-touch-icon.png": "0dd3621bfd1755ce",
  "icons/icon-192.png": "c55a69e558b6ea21",
  "icons/icon-512.png": "9d3f0c22d0002005",
  "./": "e45afae3deb1d13d",
  "manifest.webmanifest": "c689c9389e221066",
  "style.css": "66cf3b314d7b18a1"
};

const CACHE = `reading-list-${VERSION}`;

async function download(path, hash) {
  const res = await fetch(new Request(path, { cache: "reload" }));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  const digest = await crypto.subtle.digest("SHA-256", await res.clone().arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  // 配信の切り替わり中は新旧が混ざる。そろうまでは前の版のまま動かす
  if (!hex.startsWith(hash)) throw new Error(`${path}: 版が違う`);
  return [path, res];
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const files = await Promise.all(Object.entries(FILES).map(([path, hash]) => download(path, hash)));
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(([path, res]) => cache.put(path, res)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("reading-list-") && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === "navigate" ? "./" : e.request;
    return (await cache.match(key, { ignoreSearch: true })) ?? fetch(e.request);
  })());
});
