// VERSIONとFILESは tools/stamp.py が配信ファイルの中身から計算して書き込む
const VERSION = "dd7cd5dc49e3";
const FILES = {
  "app.js": "8b22ac14882dfe58",
  "core.js": "d8d9d59c5ed1c274",
  "icons/apple-touch-icon.png": "e46daa0a61187c27",
  "icons/icon-192.png": "6fe1f3f02e43665b",
  "icons/icon-512.png": "de910dd96f4c6af6",
  "./": "8d00516726112035",
  "manifest.webmanifest": "e1069f62ec3e3984",
  "style.css": "d0587f6463eb55d6"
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
