import {
  EMPTY, arrangeResults, cleanAuthor, findSame, makeBackup, makeBook, mergeBooks,
  parseBackup, parseLines, requestText, searchUrl, selectBooks,
} from "./core.js";

const KEY = "reading-list";
const DAY = 86400000;
const SEARCH_TIMEOUT = 60000;
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

// ---- 保存 ----

const BROKEN = `${KEY}.broken-`;
let saveFailed = false;
let saveLocked = false;
let state = load();

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(EMPTY);
    const data = JSON.parse(raw);
    if (!Array.isArray(data.books)) throw new Error("形式が違う");
    return {
      version: 1,
      books: data.books.filter((b) => b && typeof b === "object").map((b) => makeBook(b)),
      lastBackup: Number(data.lastBackup) || 0,
    };
  } catch {
    // 読めない記録は別の名前で残す。残せないときは、上書きしないよう保存を止める
    try {
      if (raw && !brokenKeys().some((k) => localStorage.getItem(k) === raw)) localStorage.setItem(BROKEN + Date.now(), raw);
    } catch {
      saveLocked = saveFailed = true;
    }
    return structuredClone(EMPTY);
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
    localStorage.setItem(KEY, JSON.stringify(state));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
  render();
}

function addBooks(items) {
  const now = Date.now();
  // 先頭の本が「新しい順」で上に来るようにする
  const books = items.map((it, i) => makeBook({ ...it, createdAt: now - i }, now));
  state.books.push(...books);
  save();
  navigator.storage?.persist?.().catch(() => {});
  return books;
}

function updateBook(id, changes) {
  const i = state.books.findIndex((b) => b.id === id);
  if (i < 0) return;
  state.books[i] = { ...state.books[i], ...changes, updatedAt: Date.now() };
  save();
}

// ---- お知らせ ----

let toastTimer;
function toast(text, undo) {
  const box = $("toast");
  // 画面を開いている間は、その中に置かないと押せない
  (document.querySelector("dialog[open]") ?? document.body).append(box);
  $("toast-text").textContent = text;
  $("toast-undo").hidden = !undo;
  $("toast-undo").onclick = () => {
    box.hidden = true;
    undo();
  };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 7000 : 3500);
}

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isPhone = isIOS || /Android/.test(ua);
const isInstalled = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isInsideApp = /\bLine\/|FBAN|FBAV|Instagram/.test(ua);
let installPrompt = null;

addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  render();
});
addEventListener("appinstalled", () => {
  installPrompt = null;
  toast("ホーム画面に追加しました。これからはそちらから開いてください");
});

function installNotice() {
  if (isInstalled || !isPhone) return null;
  if (isInsideApp) {
    return el("div", { className: "notice" }, el("p", {
      textContent: `この画面では記録が残らないことがあります。画面のメニューから「${isIOS ? "Safariで開く" : "ほかのブラウザで開く"}」を選んでください。`,
    }));
  }
  const how = isIOS
    ? "本を登録する前に、ホーム画面に追加してください。共有ボタン（四角から上向きの矢印）を押し、「ホーム画面に追加」を選びます。追加したあとは、ホーム画面の「読みたい本」から開きます。"
    : "ホーム画面に追加すると、アプリのように開けます。";
  const button = installPrompt && el("button", {
    className: "primary", type: "button", textContent: "ホーム画面に追加",
    onclick: async () => {
      const p = installPrompt;
      installPrompt = null;
      await p.prompt();
      render();
    },
  });
  const manual = !isIOS && !button
    && el("p", { textContent: "ブラウザ右上の「︙」を押し、「ホーム画面に追加」を選びます。" });
  return el("div", { className: "notice" }, el("p", { textContent: how }), button, manual);
}

function backupNotice() {
  if (state.books.length < 5) return null;
  const since = state.lastBackup || Math.min(...state.books.map((b) => b.createdAt));
  const changed = state.books.some((b) => b.updatedAt > state.lastBackup);
  if (!changed || Date.now() - since < 30 * DAY) return null;
  return el("div", { className: "notice" },
    el("p", { textContent: "しばらくバックアップしていません。スマホの故障に備えて、LINEやメールなどに送っておくと安心です。" }),
    el("button", { className: "primary", type: "button", textContent: "バックアップを送る", onclick: backup }));
}

function saveNotice() {
  return saveFailed && el("div", { className: "notice" }, el("p", {
    textContent: "記録を保存できませんでした。このまま閉じると、いまの変更が消えます。設定からバックアップを送ってください。",
  }));
}

function brokenNotice() {
  const keys = brokenKeys();
  if (!keys.length) return null;
  return el("div", { className: "notice" },
    el("p", { textContent: "前の記録を読み取れませんでした。記録は消さずに残してあります。下のボタンで家族に送って、相談してください。バックアップがあれば、設定から戻せます。" }),
    el("button", { className: "primary", type: "button", textContent: "読めない記録を送る", onclick: async () => {
      const text = keys.map((k) => localStorage.getItem(k)).join("\n\n");
      if (!await sendFile("読めない記録.txt", text)) return;
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        localStorage.removeItem(k);
        localStorage.setItem(k.replace(BROKEN, `${KEY}.sent-`), raw);
      }
      render();
    } }));
}

// ---- 一覧 ----

function checkButton(kind, label, book) {
  const b = el("button", { className: `check ${kind}`, type: "button", textContent: label });
  b.setAttribute("aria-pressed", book[kind]);
  b.setAttribute("aria-label", `${label}：${book.title}`);
  b.onclick = () => toggle(book.id, kind);
  return b;
}

function toggle(id, kind) {
  const book = state.books.find((b) => b.id === id);
  if (!book) return;
  const label = kind === "bought" ? "買った" : "読んだ";
  const value = !book[kind];
  updateBook(id, { [kind]: value });
  const title = book.title.length > 12 ? `${book.title.slice(0, 12)}…` : book.title;
  toast(`「${title}」：${value ? label : `${label}を取り消し`}`, () => updateBook(id, { [kind]: !value }));
}

function bookItem(book) {
  const open = el("button", { className: "open", type: "button", onclick: () => openEdit(book.id) },
    el("strong", { textContent: book.title }),
    book.author && el("span", { textContent: book.author }),
    book.memo.trim() && el("span", { className: "memo", textContent: book.memo.trim() }));
  return el("li", {}, open, el("div", { className: "checks" },
    checkButton("bought", "買った", book), checkButton("read", "読んだ", book)));
}

function render() {
  const filter = { query: $("query").value, bought: $("f-bought").value, read: $("f-read").value, sort: $("sort").value };
  const found = selectBooks(state.books, filter);
  const total = state.books.length;
  const narrowed = Boolean(filter.query.trim()) || filter.bought !== "all" || filter.read !== "all";

  $("notices").replaceChildren(...[saveNotice(), brokenNotice(), installNotice(), backupNotice()].filter(Boolean));
  $("count").textContent = total ? (narrowed ? `${total}冊のうち${found.length}冊` : `${total}冊`) : "";

  // 操作していたボタンのフォーカスを、描き直した後も保つ
  const focused = document.activeElement?.closest?.("#list button")?.getAttribute("aria-label");
  $("list").replaceChildren(...found.map(bookItem));
  if (focused) {
    [...$("list").querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === focused)?.focus({ preventScroll: true });
  }

  const empty = $("empty");
  empty.hidden = found.length > 0;
  if (!total) {
    empty.replaceChildren(
      el("p", { textContent: "まだ本がありません。" }),
      el("button", { className: "second", type: "button", textContent: "メモ帳から移す", onclick: () => openAdd("paste") }));
  } else if (!found.length) {
    empty.replaceChildren(
      el("p", { textContent: "当てはまる本がありません。" }),
      el("button", { className: "second", type: "button", textContent: "すべての本を出す", onclick: () => {
        $("query").value = "";
        $("f-bought").value = $("f-read").value = "all";
        render();
      } }));
  }
}

for (const id of ["query", "f-bought", "f-read", "sort"]) $(id).addEventListener("input", render);

// ---- 本の情報 ----

let editing = null;

function openEdit(id) {
  const book = state.books.find((b) => b.id === id);
  if (!book) return;
  editing = id;
  $("e-title").value = book.title;
  $("e-author").value = book.author;
  $("e-memo").value = book.memo;
  $("e-info").textContent = [book.publisher, book.year && `${book.year}年`].filter(Boolean).join("　");
  showEditChecks();
  $("edit").showModal();
  $("edit").scrollTop = 0;
}

function showEditChecks() {
  const book = state.books.find((b) => b.id === editing);
  if (!book) return;
  $("e-bought").setAttribute("aria-pressed", book.bought);
  $("e-read").setAttribute("aria-pressed", book.read);
}

for (const kind of ["bought", "read"]) {
  $(`e-${kind}`).onclick = () => {
    const book = state.books.find((b) => b.id === editing);
    if (book) updateBook(editing, { [kind]: !book[kind] });
    showEditChecks();
  };
}
$("e-memo").oninput = (e) => updateBook(editing, { memo: e.target.value });
$("e-author").oninput = (e) => updateBook(editing, { author: e.target.value.trim() });
// 題名は書き終えたときに確定する。空なら元の題名のままにする
function commitTitle() {
  const book = state.books.find((b) => b.id === editing);
  if (!book) return;
  const title = $("e-title").value.trim();
  // 題名を変えたら、検索で得た読みは合わなくなる
  if (title && title !== book.title) updateBook(editing, { title, yomi: "" });
  else $("e-title").value = book.title;
}
$("e-title").onchange = commitTitle;
$("edit").addEventListener("close", () => {
  commitTitle();
  editing = null;
});
addEventListener("pagehide", commitTitle);
$("edit-form").onsubmit = (e) => e.preventDefault();
$("e-delete").onclick = () => {
  const i = state.books.findIndex((b) => b.id === editing);
  $("edit").close();
  if (i < 0) return;
  const [book] = state.books.splice(i, 1);
  save();
  toast("本を消しました", () => {
    state.books.splice(i, 0, book);
    save();
  });
};

// ---- 本を追加 ----

function openAdd(tab) {
  showTab(tab);
  $("add").showModal();
  $("add").scrollTop = 0;
}

function showTab(name) {
  for (const t of ["find", "hand", "paste"]) {
    $(`t-${t}`).setAttribute("aria-selected", t === name);
    $(`p-${t}`).hidden = t !== name;
  }
}

$("open-add").onclick = () => openAdd("find");
for (const t of ["find", "hand", "paste"]) $(`t-${t}`).onclick = () => showTab(t);

$("hand-form").onsubmit = (e) => {
  e.preventDefault();
  const book = {
    title: $("h-title").value.trim(), author: $("h-author").value, memo: $("h-memo").value,
    bought: $("h-bought").checked, read: $("h-read").checked,
  };
  if (!book.title) return;
  if (findSame(state.books, book)) {
    toast("同じ本が、もう登録されています");
    return;
  }
  addBooks([book]);
  e.target.reset();
  toast(`「${book.title}」を登録しました`);
};

// ---- 本をさがす ----

const thisYear = new Date().getFullYear();
for (const [years, label] of [[1, "ここ1年"], [3, "ここ3年"], [10, "ここ10年"], [30, "ここ30年"]]) {
  $("s-from").append(el("option", { value: String(thisYear - years), textContent: label }));
}

let searching = null;

$("find-form").onsubmit = async (e) => {
  e.preventDefault();
  const q = { title: $("s-title").value, author: $("s-author").value, keyword: $("s-keyword").value, from: $("s-from").value };
  const status = $("s-status");
  if (!(q.title + q.author + q.keyword).trim()) {
    status.textContent = "題名か著者名を入れてください。";
    return;
  }
  document.activeElement?.blur();
  searching?.abort();
  const control = new AbortController();
  searching = control;
  const timer = setTimeout(() => control.abort("timeout"), SEARCH_TIMEOUT);
  const slow = setTimeout(() => { status.textContent = "さがしています。もう少しかかります…"; }, 6000);
  status.textContent = "さがしています…";
  $("s-list").replaceChildren();
  try {
    const { items, total } = await searchNdl(q, control.signal);
    clearTimeout(slow);
    status.textContent = !items.length ? "見つかりませんでした。言葉を短くするか、ひらがなで入れてみてください。"
      : total > 60 ? `${total}件のうち一部を出しています。著者名も入れると、しぼり込めます。`
        : `${items.length}冊見つかりました。`;
    $("s-list").replaceChildren(...items.map(resultItem));
    if (!items.length && q.title.trim()) $("s-list").append(resultItem({ title: q.title.trim(), author: q.author.trim() }));
  } catch {
    // 新しい検索に置き換わったときは、何も出さない
    if (searching !== control) return;
    status.textContent = navigator.onLine === false
      ? "インターネットにつながっていません。「自分で書く」からは登録できます。"
      : "いまは検索できませんでした。少し待ってもう一度さがすか、「自分で書く」から登録してください。";
  } finally {
    clearTimeout(slow);
    clearTimeout(timer);
  }
};

async function searchNdl(q, signal) {
  const res = await fetch(searchUrl(q), { signal, referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = new DOMParser().parseFromString(await res.text(), "text/xml");
  if (xml.querySelector("parsererror")) throw new Error("読み取れない応答");
  const get = (node, name) => node.getElementsByTagNameNS("*", name)[0]?.textContent.trim() ?? "";
  const items = [...xml.getElementsByTagName("item")].map((item) => {
    const volume = get(item, "volume");
    return {
      title: [get(item, "title"), volume].filter(Boolean).join(" "),
      author: cleanAuthor(get(item, "creator")),
      publisher: get(item, "publisher"),
      year: get(item, "issued").match(/\d{4}/)?.[0] ?? "",
      yomi: get(item, "titleTranscription"),
    };
  });
  return { items: arrangeResults(items, q.title), total: Number(get(xml, "totalResults")) || 0 };
}

function what(item) {
  const info = [item.publisher, item.year && `${item.year}年`].filter(Boolean).join("　");
  return el("div", { className: "what" },
    el("strong", { textContent: item.title }),
    item.author && el("span", { textContent: item.author }),
    info && el("span", { textContent: info }),
    item.memo && el("span", { textContent: item.memo }));
}

function resultItem(item) {
  const button = el("button", { type: "button" });
  const show = () => {
    const have = Boolean(findSame(state.books, item));
    button.textContent = have ? "登録ずみ" : "追加";
    button.className = have ? "second" : "primary";
    button.disabled = have;
    button.setAttribute("aria-label", `${button.textContent}：${item.title}`);
  };
  button.onclick = () => {
    const [book] = addBooks([item]);
    show();
    toast("登録しました", () => {
      state.books = state.books.filter((b) => b.id !== book.id);
      save();
      show();
    });
  };
  show();
  return el("li", {}, what(item), button);
}

$("ask-send").onclick = async () => {
  const wish = $("ask-text").value;
  if (!wish.trim()) {
    toast("読みたい本を書いてください");
    return;
  }
  const text = requestText(wish);
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("文章をコピーしました。LINEなどに貼り付けて送ってください");
  } catch {
    toast("送れませんでした");
  }
};

// ---- まとめて ----

let pasted = [];

$("paste-form").onsubmit = (e) => {
  e.preventDefault();
  const seen = [];
  pasted = parseLines($("p-text").value).map((item) => {
    const have = Boolean(findSame(state.books, item));
    const twice = !have && Boolean(findSame(seen, item));
    seen.push(item);
    return { item, on: !have && !twice, note: have ? "登録ずみ" : twice ? "上と同じ本" : "" };
  });
  if (!pasted.length) {
    toast("本の題名を貼り付けてください");
    return;
  }
  $("p-list").replaceChildren(...pasted.map((row) => {
    const box = el("input", { type: "checkbox", checked: row.on, onchange: () => { row.on = box.checked; showPasteCount(); } });
    const label = el("label", { className: "tick" }, box, what(row.item));
    if (row.note) label.lastChild.append(el("span", { textContent: `※${row.note}` }));
    return el("li", {}, label);
  }));
  showPasteCount();
  showConfirm(true);
};

function showPasteCount() {
  const n = pasted.filter((r) => r.on).length;
  $("p-save").textContent = `${n}冊を登録する`;
  $("p-save").disabled = !n;
}

function showConfirm(on) {
  $("paste-form").hidden = on;
  $("confirm-form").hidden = !on;
  $("add").scrollTop = 0;
}

$("p-back").onclick = () => showConfirm(false);
$("confirm-form").onsubmit = (e) => {
  e.preventDefault();
  const marks = { bought: $("p-bought").checked, read: $("p-read").checked };
  const added = addBooks(pasted.filter((r) => r.on).map((r) => ({ ...r.item, ...marks })));
  const ids = new Set(added.map((b) => b.id));
  pasted = [];
  $("p-text").value = "";
  e.target.reset();
  showConfirm(false);
  $("add").close();
  toast(`${added.length}冊を登録しました`, () => {
    state.books = state.books.filter((b) => !ids.has(b.id));
    save();
  });
};

// ---- バックアップ ----

// 送れたらtrue、本人がやめたらfalse
async function sendFile(name, text) {
  // スマホの共有機能が扱える種類にするため、拡張子はtxtにする
  const file = new File([text], name, { type: "text/plain" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e.name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(file);
  el("a", { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

async function backup() {
  const d = new Date();
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  if (!await sendFile(`読みたい本-${day}.txt`, makeBackup(state.books))) return;
  state.lastBackup = Date.now();
  save();
  showBackupWhen();
  toast("バックアップしました");
}

function showBackupWhen() {
  $("backup-when").textContent = state.lastBackup
    ? `前回のバックアップ：${new Date(state.lastBackup).toLocaleDateString("ja-JP")}`
    : "まだバックアップしていません。";
}

$("backup").onclick = backup;
$("open-settings").onclick = () => {
  showBackupWhen();
  $("restore-result").textContent = "";
  $("settings").showModal();
};
$("restore").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const r = mergeBooks(state.books, parseBackup(await file.text()));
    state.books = r.books;
    save();
    $("restore-result").textContent = r.added || r.updated
      ? `${r.added}冊を追加し、${r.updated}冊を新しい内容にしました。`
      : "追加する本はありませんでした。";
  } catch (err) {
    $("restore-result").textContent = err.message;
  }
  e.target.value = "";
};

// ---- 全体 ----

for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();
for (const d of document.querySelectorAll("dialog")) {
  d.addEventListener("close", () => d.contains($("toast")) && document.body.append($("toast")));
}

addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  state = load();
  render();
});

render();

if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
