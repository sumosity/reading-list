// VERSIONとFILESは tools/stamp.py が配信ファイルの中身から計算して書き込む
const VERSION = "bca8ad12e7b7";
const DATA = "80efb3159af928bc";
const FILES = {
  "app.js": "87a0a8a1e1a95f63",
  "core.js": "5777ecd9e569faad",
  "icons/apple-touch-icon.png": "0dd3621bfd1755ce",
  "icons/icon-192.png": "c55a69e558b6ea21",
  "icons/icon-512.png": "9d3f0c22d0002005",
  "./": "33c030d02ed5f12f",
  "library.js": "c44297411f024216",
  "manifest.webmanifest": "c689c9389e221066",
  "style.css": "9947a7185f6cca60",
  "worker.js": "b5c114ceaef1a723"
};

const CACHE = `reading-list-${VERSION}`;
// 本データは大きいので、使うときに取り込み、中身が変わるまで持ち続ける
const DATA_PATH = "data/books.txt";
const DATA_CACHE = `reading-list-data-${DATA}`;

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
      if (name.startsWith("reading-list-") && name !== CACHE && name !== DATA_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.href === new URL(DATA_PATH, registration.scope).href) {
    e.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const kept = await cache.match(DATA_PATH);
      if (kept) return kept;
      try {
        const [, res] = await download(DATA_PATH, DATA);
        await cache.put(DATA_PATH, res.clone()).catch(() => {});
        return res;
      } catch {
        // 中身の合わない本データは使わない。次に使うときに取り直す
        return Response.error();
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === "navigate" ? "./" : e.request;
    return (await cache.match(key, { ignoreSearch: true })) ?? fetch(e.request);
  })());
});
