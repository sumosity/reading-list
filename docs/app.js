import { arrange, cleanAuthor, findSame, makeBook, normalize, parseLines, searchPlans, searchUrl, selectBooks } from "./core.js";

const KEY = "reading-list";
const BROKEN = `${KEY}.broken-`;
const BG = `${KEY}.bg`;
const COLORS = [
  ["white", "白", "#ffffff"], ["cream", "クリーム", "#fbf5e6"], ["green", "緑", "#edf5ec"], ["blue", "青", "#ebf3fa"],
  ["pink", "ピンク", "#fbeef1"], ["gray", "グレー", "#eeeeee"], ["black", "黒", "#151515"],
];
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

// ---- 保存 ----

let saveFailed = false;
let saveLocked = false;
let books = load();

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data.books)) throw new Error("形式が違う");
    return data.books.filter((b) => b && typeof b === "object").map((b) => makeBook(b));
  } catch {
    // 読めない記録は別の名前で残す。残せないときは、上書きしないよう保存を止める
    try {
      if (raw && !brokenKeys().some((k) => localStorage.getItem(k) === raw)) localStorage.setItem(BROKEN + Date.now(), raw);
    } catch {
      saveLocked = saveFailed = true;
    }
    return [];
  }
}

function brokenKeys() {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(BROKEN));
  } catch {
    return [];
  }
}

function save() {
  try {
    if (saveLocked) throw new Error("読めない記録を退避できていない");
    localStorage.setItem(KEY, JSON.stringify({ version: 1, books }));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
  render();
}

// 登録し、取り消す関数を返す
function addBooks(items) {
  const now = Date.now();
  // 先頭の本が「新しい順」で上に来るようにする
  const added = items.map((it, i) => makeBook({ ...it, createdAt: now - i }, now));
  books.push(...added);
  save();
  navigator.storage?.persist?.().catch(() => {});
  return () => {
    const ids = new Set(added.map((b) => b.id));
    books = books.filter((b) => !ids.has(b.id));
    save();
  };
}

function updateBook(id, changes) {
  const i = books.findIndex((b) => b.id === id);
  if (i < 0) return;
  books[i] = { ...books[i], ...changes, updatedAt: Date.now() };
  save();
}

// ---- お知らせ ----

let toastTimer;
function toast(text, undo) {
  $("toast-text").textContent = text;
  $("toast-undo").hidden = !undo;
  $("toast-undo").onclick = () => {
    $("toast").hidden = true;
    undo();
  };
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, undo ? 6000 : 2500);
}

const isPhone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
const isInstalled = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let installPrompt = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  render();
});
addEventListener("appinstalled", () => {
  installPrompt = null;
  render();
});

function notices() {
  const line = (textContent) => el("p", { textContent });
  return [
    saveFailed && line("保存できませんでした"),
    brokenKeys().length > 0 && line("前の記録を読み取れませんでした（データは残っています）"),
    // iPhoneでは、ブラウザで登録した本がホーム画面のアプリに引き継がれない
    isPhone && !isInstalled && (installPrompt
      ? el("button", { type: "button", textContent: "ホーム画面に追加", onclick: () => installPrompt?.prompt() })
      : line("ホーム画面に追加してから使ってください")),
  ].filter(Boolean);
}

// ---- 一覧 ----

function name(item) {
  return el("span", {}, item.title, item.author && el("small", { textContent: item.author }));
}

function checkButton(kind, label, book) {
  const b = el("button", { className: "check", type: "button", onclick: () => toggle(book.id, kind) });
  b.setAttribute("aria-pressed", book[kind]);
  b.setAttribute("aria-label", `${label}：${book.title}`);
  return b;
}

function toggle(id, kind) {
  const book = books.find((b) => b.id === id);
  if (!book) return;
  const value = !book[kind];
  updateBook(id, { [kind]: value });
  // 絞り込み中は、チェックした本が一覧から消えることがある
  if ($("state").value !== "all") toast(book.title.slice(0, 14), () => updateBook(id, { [kind]: !value }));
}

function bookRow(book) {
  const text = name(book);
  const memo = book.memo.trim();
  if (memo) text.append(el("small", { textContent: `✎ ${memo.slice(0, 40)}` }));
  return el("li", {},
    el("button", { className: "name", type: "button", onclick: () => openEdit(book.id) }, text),
    checkButton("bought", "買った", book), checkButton("read", "読んだ", book));
}

function render() {
  const { hits, maybe } = selectBooks(books, { query: $("query").value, state: $("state").value, sort: $("sort").value });
  $("notices").replaceChildren(...notices());
  // 操作していたボタンのフォーカスを、描き直した後も保つ
  const focused = document.activeElement?.closest?.(".check")?.getAttribute("aria-label");
  $("list").replaceChildren(...hits.map(bookRow));
  $("maybe").replaceChildren(...maybe.map(bookRow));
  if (focused) [...document.querySelectorAll(".check")].find((b) => b.getAttribute("aria-label") === focused)?.focus({ preventScroll: true });
  $("maybe-h").hidden = !maybe.length;
  $("none").hidden = hits.length + maybe.length > 0;
  $("none").textContent = books.length ? "見つかりません" : "まだ本がありません";
}

for (const id of ["query", "state", "sort"]) $(id).addEventListener("input", render);

// ---- 画面の切り替え ----

function show(view) {
  for (const b of document.querySelectorAll("nav button")) {
    const on = b.dataset.view === view;
    $(`v-${b.dataset.view}`).hidden = !on;
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  scrollTo(0, 0);
}
for (const b of document.querySelectorAll("nav button")) b.onclick = () => show(b.dataset.view);

// ---- 編集 ----

let editing = null;

function openEdit(id) {
  const book = books.find((b) => b.id === id);
  if (!book) return;
  editing = id;
  $("e-title").value = book.title;
  $("e-author").value = book.author;
  $("e-memo").value = book.memo;
  $("edit").showModal();
  // 開いただけでキーボードを出さない
  document.activeElement?.blur();
}

// 題名と著者は書き終えたときに確定する。題名が空なら元のままにする
function commitEdit() {
  const book = books.find((b) => b.id === editing);
  if (!book) return;
  const title = $("e-title").value.trim() || book.title;
  const author = $("e-author").value.trim();
  $("e-title").value = title;
  if (title === book.title && author === book.author) return;
  // 前の題名と著者の読みは合わなくなるので、調べ直す
  updateBook(editing, { title, author, yomi: "", authorYomi: "", looked: false });
}
$("e-title").onchange = $("e-author").onchange = commitEdit;
$("e-memo").oninput = (e) => updateBook(editing, { memo: e.target.value });
$("edit").addEventListener("close", () => {
  commitEdit();
  editing = null;
});
addEventListener("pagehide", commitEdit);
$("edit-form").onsubmit = (e) => {
  e.preventDefault();
  $("edit").close();
};
$("e-close").onclick = () => $("edit").close();
$("edit").onclick = (e) => e.target === $("edit") && $("edit").close();
$("e-delete").onclick = () => {
  commitEdit();
  const i = books.findIndex((b) => b.id === editing);
  $("edit").close();
  if (i < 0) return;
  const [book] = books.splice(i, 1);
  save();
  toast("削除しました", () => {
    books.splice(i, 0, book);
    save();
  });
};

// ---- 国立国会図書館サーチ ----

async function askNdl(plan, signal) {
  let res = await fetch(searchUrl(plan), { signal, referrerPolicy: "no-referrer" });
  if (res.status === 429) {
    // 混んでいるときは、少し待って1回だけ尋ね直す
    await sleep(5000);
    res = await fetch(searchUrl(plan), { signal, referrerPolicy: "no-referrer" });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = new DOMParser().parseFromString(await res.text(), "text/xml");
  if (xml.querySelector("parsererror")) throw new Error("読み取れない応答");
  const get = (node, tag) => node.getElementsByTagNameNS("*", tag)[0]?.textContent.trim() ?? "";
  return [...xml.getElementsByTagName("item")].map((item) => ({
    title: [get(item, "title"), get(item, "volume")].filter(Boolean).join(" "),
    author: cleanAuthor(get(item, "creator")),
    year: get(item, "issued").match(/\d{4}/)?.[0] ?? "",
    yomi: get(item, "titleTranscription"),
    authorYomi: cleanAuthor(get(item, "creatorTranscription")),
  }));
}

// ---- 登録 ----

const SHOWN = 30;
let suggest = null;
let suggestTimer;

function wanted() {
  return { title: $("a-title").value.trim(), author: $("a-author").value.trim() };
}

function clearSuggest() {
  clearTimeout(suggestTimer);
  suggest?.abort();
  suggest = null;
  $("s-cap").textContent = "";
  $("s-list").replaceChildren();
}

async function runSuggest() {
  const want = wanted();
  clearSuggest();
  if (Math.max(want.title.length, want.author.length) < 2) return;
  const control = new AbortController();
  suggest = control;
  const timer = setTimeout(() => control.abort(), 90000);
  const cap = (text) => { $("s-cap").textContent = text; };
  const all = [];
  let result = arrange([], want);
  cap("検索中…");
  try {
    for (const plan of searchPlans(want)) {
      const items = await askNdl(plan, control.signal);
      if (suggest !== control) return;
      all.push(...items);
      result = arrange(all, want);
      $("s-list").replaceChildren(...result.items.slice(0, SHOWN).map(suggestRow));
      if (result.enough) break;
    }
  } catch {
    if (suggest !== control) return;
    if (!result.items.length) cap(navigator.onLine === false ? "オフラインです" : "検索できませんでした");
  } finally {
    clearTimeout(timer);
    if (suggest === control) suggest = null;
  }
  const items = (result.items.length ? result.items : result.rest).slice(0, SHOWN);
  if (items.length) {
    $("s-list").replaceChildren(...items.map(suggestRow));
    cap(result.found ? "候補" : "もしかして");
  } else if ($("s-cap").textContent === "検索中…") {
    cap("候補がありません");
  }
}

function suggestRow(item) {
  const button = el("button", { className: "plus", type: "button" });
  const draw = () => {
    const have = Boolean(findSame(books, item));
    button.textContent = have ? "✓" : "＋";
    button.disabled = have;
    button.setAttribute("aria-label", `${have ? "登録済み" : "登録"}：${item.title}`);
  };
  const add = () => {
    if (findSame(books, item)) return;
    const undo = addBooks([{ ...item, looked: true }]);
    draw();
    toast("登録しました", () => {
      undo();
      draw();
    });
  };
  button.onclick = add;
  draw();
  return el("li", {}, el("button", { className: "name", type: "button", onclick: add }, name(item)), button);
}

for (const id of ["a-title", "a-author"]) {
  $(id).addEventListener("input", () => {
    $("a-save").disabled = !wanted().title;
    clearSuggest();
    suggestTimer = setTimeout(runSuggest, 1000);
  });
}
$("add-form").onsubmit = (e) => {
  e.preventDefault();
  document.activeElement?.blur();
  runSuggest();
};
$("a-save").onclick = () => {
  const item = wanted();
  if (!item.title) return;
  if (findSame(books, item)) {
    toast("登録済みです");
    return;
  }
  toast("登録しました", addBooks([item]));
  $("add-form").reset();
  $("a-save").disabled = true;
  clearSuggest();
};

// ---- まとめて登録 ----

let rows = null;

function showBulk(on) {
  rows = null;
  $("bulk").hidden = !on;
  $("add-form").hidden = on;
  clearSuggest();
  drawBulk();
}

function drawBulk() {
  $("b-text").hidden = Boolean(rows);
  $("b-list").hidden = !rows;
  const n = rows?.filter((r) => r.on).length;
  $("b-next").textContent = rows ? `${n}冊を登録` : "次へ";
  $("b-next").disabled = n === 0;
}

$("to-bulk").onclick = () => showBulk(true);
$("b-back").onclick = () => {
  if (!rows) {
    showBulk(false);
    return;
  }
  rows = null;
  drawBulk();
};
$("bulk").onsubmit = (e) => {
  e.preventDefault();
  if (rows) {
    const items = rows.filter((r) => r.on).map((r) => r.item);
    $("b-text").value = "";
    showBulk(false);
    show("list");
    toast(`${items.length}冊を登録しました`, addBooks(items));
    return;
  }
  const seen = [];
  const read = parseLines($("b-text").value).map((item) => {
    const on = !findSame(books, item) && !findSame(seen, item);
    seen.push(item);
    return { item, on };
  });
  if (!read.length) return;
  rows = read;
  $("b-list").replaceChildren(...rows.map((row) => {
    const box = el("input", { type: "checkbox", checked: row.on, onchange: () => {
      row.on = box.checked;
      drawBulk();
    } });
    return el("li", {}, el("label", {}, box, name(row.item)));
  }));
  drawBulk();
};

// ---- 読み ----

// 手で登録した本も、かなで探せるように、題名と著者の読みを1冊ずつゆっくり調べる
async function lookUpReadings() {
  for (;;) {
    await sleep(8000);
    if (document.hidden || navigator.onLine === false || suggest || editing) continue;
    const book = books.find((b) => !b.looked);
    if (!book) continue;
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 60000);
    try {
      const items = await askNdl({ title: book.title, author: book.author }, control.signal);
      const same = items.filter((it) => it.yomi && normalize(it.title.split(" : ")[0]) === normalize(book.title));
      const hit = same.find((it) => normalize(it.author) === normalize(book.author)) ?? same[0];
      const now = books.find((b) => b.id === book.id);
      if (now?.title !== book.title || now.author !== book.author) continue;
      Object.assign(now, { looked: true, yomi: hit?.yomi ?? "", authorYomi: book.author ? hit?.authorYomi ?? "" : "" });
      save();
    } catch {
      // 混雑や通信の不調が続かないよう、間を空ける
      await sleep(120000);
    } finally {
      clearTimeout(timer);
    }
  }
}

// ---- 設定 ----

function setColor(id) {
  const [key, , code] = COLORS.find((c) => c[0] === id) ?? COLORS[0];
  document.documentElement.dataset.bg = key;
  document.querySelector("meta[name=theme-color]").content = code;
  return key;
}

function storedColor() {
  try {
    return localStorage.getItem(BG);
  } catch {
    return null;
  }
}

const color = setColor(storedColor());
$("colors").append(...COLORS.map(([id, label, code]) => {
  const radio = el("input", { type: "radio", name: "bg", value: id, checked: id === color, onchange: () => {
    setColor(id);
    try {
      localStorage.setItem(BG, id);
    } catch { /* 次に開いたときは白に戻る */ }
  } });
  const swatch = el("span", { className: "swatch" });
  swatch.style.background = code;
  return el("label", {}, radio, swatch, label);
}));

// ---- 全体 ----

addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  books = load();
  render();
});

show("list");
render();
lookUpReadings();

if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
