import { GENRES, addSearch, arrange, choices, cleanAuthor, pickAuthor, findSame, findSearch, findUnasked, knownAuthor, loose, makeBook, normalize, packBackup, parseLines, readBackup, readSearches, sameBooks, searchPlans, searchUrl, selectBooks, sound, titleParts, withoutVolume } from "./core.js";

const KEY = "reading-list";
const BROKEN = `${KEY}.broken-`;
const BG = `${KEY}.bg`;
const COLORS = [
  ["white", "白", "#ffffff"], ["cream", "クリーム", "#fbf5e6"], ["green", "緑", "#edf5ec"], ["blue", "青", "#ebf3fa"],
  ["pink", "ピンク", "#fbeef1"], ["gray", "グレー", "#eeeeee"], ["black", "黒", "#151515"],
];
const $ = (id) => document.getElementById(id);
// signal が中断されたら、待つのをやめる
const sleep = (ms, signal) => new Promise((ok) => {
  setTimeout(ok, ms);
  signal?.addEventListener("abort", ok, { once: true });
});

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

// ---- 保存 ----

let saveFailed = false;
// 読めなかった記録の原文。別の名前で残せるまで持ち、その間は上書きしない
let unread = null;
let books = load();

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data.books) || (data.version ?? 1) !== 1) throw new Error("形式が違う");
    return data.books.filter((b) => b && typeof b === "object").map((b) => makeBook(b));
  } catch {
    // 読めない記録は別の名前で残す。残せないときは、保存のたびに残し直す
    try {
      if (raw && !brokenKeys().some((k) => localStorage.getItem(k) === raw)) localStorage.setItem(BROKEN + Date.now(), raw);
    } catch {
      unread = raw;
      saveFailed = true;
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
    if (unread) localStorage.setItem(BROKEN + Date.now(), unread);
    unread = null;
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
  const added = items.map((it, i) => makeBook({ ...it, author: knownAuthor(books, it.author), createdAt: now - i }, now));
  books.push(...added);
  listAt = 0;
  save();
  linkBooks();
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

// ---- 本データ ----

let library = null;
let libraryJobs = new Map();

// 本データを使えないときは null を返す
function askLibrary(job, value) {
  if (!library) {
    const stop = () => {
      library?.terminate();
      library = null;
      for (const done of libraryJobs.values()) done(null);
      libraryJobs.clear();
    };
    try {
      library = new Worker("worker.js", { type: "module" });
    } catch {
      stop();
      return Promise.resolve(null);
    }
    library.onerror = stop;
    library.onmessage = ({ data: { id, result } }) => {
      libraryJobs.get(id)?.(result);
      libraryJobs.delete(id);
    };
  }
  return new Promise((done) => {
    const id = crypto.getRandomValues(new Uint32Array(1))[0];
    libraryJobs.set(id, done);
    setTimeout(() => libraryJobs.delete(id) && done(null), 30000);
    library.postMessage({ id, job, value });
  });
}

// 登録した本を本データの本と結び付け、ジャンルと読みをそろえる。画面で直したジャンルは変えない
async function linkBooks() {
  const asked = books.map(({ id, title, author }) => ({ id, title, author }));
  if (!asked.length) return;
  const found = await askLibrary("link", asked);
  if (!found) return;
  let changed = false;
  asked.forEach((was, i) => {
    const hit = found[i];
    const now = books.find((b) => b.id === was.id);
    if (!hit || !now || now.title !== was.title || now.author !== was.author) return;
    // 英字の著者名は、日本語の名前に替える
    const author = hit.author && /^[\x20-\u024f]+$/.test(now.author) ? hit.author : now.author;
    const next = { genres: (!now.tagged && hit.genres) || now.genres, author, yomi: hit.yomi || now.yomi || hit.headYomi || "", authorYomi: hit.authorYomi || now.authorYomi, looked: now.looked || Boolean(hit.genres) };
    if (Object.keys(next).every((k) => String(next[k]) === String(now[k]))) return;
    Object.assign(now, next);
    changed = true;
  });
  if (changed) save();
}

// ---- お知らせ ----

let toastTimer;
function toast(text, undo) {
  $("toast-text").textContent = saveFailed ? "保存できませんでした" : text;
  $("toast-undo").hidden = !undo;
  $("toast-undo").onclick = () => {
    $("toast").hidden = true;
    undo();
  };
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  removeEventListener("pointerdown", closeToast);
  // 「元に戻す」は、6秒たった後、次に画面のほかの所を押すまで出しておく
  toastTimer = setTimeout(() => (undo ? addEventListener("pointerdown", closeToast) : closeToast()), undo ? 6000 : 2500);
}

function closeToast(e) {
  if (e && $("toast").contains(e.target)) return;
  $("toast").hidden = true;
  removeEventListener("pointerdown", closeToast);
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
      : line(/Android/.test(navigator.userAgent) ? "ホーム画面に追加してから使ってください" : "共有ボタンの「ホーム画面に追加」をしてから使ってください。ここで登録した本は、ホーム画面のアプリに移りません")),
  ].filter(Boolean);
}

// ---- 一覧 ----

function name(item, more = "") {
  return el("span", {}, item.title, item.author && el("small", { textContent: item.author }), more && el("small", { textContent: more }));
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
  if ($("state").value !== "all") toast(`${kind === "read" ? "読了" : "購入済"}${value ? "" : "を外す"}：${book.title.slice(0, 12)}`, () => updateBook(id, { [kind]: !value }));
}

function bookRow(book, underAuthor = false) {
  const text = name(underAuthor ? { ...book, author: "" } : book);
  const memo = book.memo.trim();
  if (memo) text.append(el("small", { textContent: `✎ ${memo.slice(0, 40)}` }));
  return el("li", {},
    el("button", { className: "name", type: "button", onclick: () => openEdit(book.id) }, text),
    checkButton("bought", "購入済", book), checkButton("read", "読了", book));
}

// groups の name は、選べない見出しになる
const drawn = new Map();
function fillSelect(select, label, groups) {
  const now = select.value;
  const all = now && !groups.some((g) => g.items.includes(now)) ? [{ name: "", items: [now] }, ...groups] : groups;
  const key = JSON.stringify(all);
  if (drawn.get(select) !== key) {
    drawn.set(select, key);
    select.replaceChildren(new Option(label, ""), ...all.flatMap(({ name: head, items }) => {
      const options = items.map((v) => new Option(v, v));
      return head ? [el("optgroup", { label: head }, ...options)] : options;
    }));
    select.value = now;
  }
  select.classList.toggle("on", Boolean(now));
}

function render() {
  const { genres, authors } = choices(books);
  fillSelect($("genre"), "ジャンル", [{ name: "", items: genres }]);
  fillSelect($("author"), "著者", authors);
  const { hits, maybe, groups } = selectBooks(books, {
    query: $("query").value, state: $("state").value, sort: $("sort").value, genre: $("genre").value, author: $("author").value,
  });
  $("notices").replaceChildren(...notices());
  $("state").classList.toggle("on", $("state").value !== "all");
  // 操作していたボタンのフォーカスを、描き直した後も保つ
  const focused = document.activeElement?.closest?.(".check")?.getAttribute("aria-label");
  const byAuthor = $("sort").value === "author";
  $("list").replaceChildren(...groups.flatMap(({ name: head, items }) => [
    ...(head ? [el("li", { className: "sec", textContent: head })] : []), ...items.map((b) => bookRow(b, byAuthor)),
  ]));
  $("maybe").replaceChildren(...maybe.map((b) => bookRow(b)));
  if (focused) [...document.querySelectorAll(".check")].find((b) => b.getAttribute("aria-label") === focused)?.focus({ preventScroll: true });
  $("maybe-h").hidden = !maybe.length;
  $("none").hidden = hits.length + maybe.length > 0;
  $("none").textContent = books.length ? "見つかりません" : "まだ本がありません";
}

for (const id of ["query", "state", "sort", "genre", "author"]) $(id).addEventListener("input", render);

// ---- 画面の切り替え ----

// 一覧の見ていた位置。戻ったときに同じ所を出し、本を足したら先頭に戻す
let listAt = 0;

function show(view) {
  const from = document.querySelector("nav [aria-current]")?.dataset.view;
  if (from === "list" && view !== "list") listAt = scrollY;
  for (const b of document.querySelectorAll("nav button")) {
    const on = b.dataset.view === view;
    $(`v-${b.dataset.view}`).hidden = !on;
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  // 本データの読み込みを先に始めておく
  if (view === "add") askLibrary("link", []);
  scrollTo(0, view === "list" && from !== "list" ? listAt : 0);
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
  drawGenres();
  $("edit").showModal();
  // 開いただけでキーボードを出さない
  document.activeElement?.blur();
}

function drawGenres() {
  const chosen = books.find((b) => b.id === editing)?.genres ?? [];
  for (const b of $("e-genres").querySelectorAll("button")) b.setAttribute("aria-pressed", chosen.includes(b.textContent));
}
$("e-genres").append(...GENRES.map((g) => el("button", { type: "button", textContent: g, onclick: () => {
  const chosen = books.find((b) => b.id === editing)?.genres ?? [];
  updateBook(editing, { genres: GENRES.filter((x) => (x === g) !== chosen.includes(x)), tagged: true });
  drawGenres();
} })));

// 題名と著者は書き終えたときに確定する。題名が空なら元のままにする
function commitEdit() {
  const book = books.find((b) => b.id === editing);
  if (!book) return;
  const title = $("e-title").value.trim() || book.title;
  const author = $("e-author").value.trim();
  $("e-title").value = title;
  if (title === book.title && author === book.author) return;
  // 前の題名と著者の読みは合わなくなるので、調べ直す
  // 著者を消したときは、調べ直して入れ直さない
  updateBook(editing, { title, author, yomi: "", authorYomi: "", asked: false, looked: Boolean(book.author && !author) });
  linkBooks().then(drawGenres);
}
$("e-title").onchange = $("e-author").onchange = commitEdit;
// メモは、手が止まったときと、閉じるときに保存する
let memoTimer;
function commitMemo() {
  clearTimeout(memoTimer);
  const book = books.find((b) => b.id === editing);
  if (book && book.memo !== $("e-memo").value) updateBook(editing, { memo: $("e-memo").value });
}
$("e-memo").oninput = () => {
  clearTimeout(memoTimer);
  memoTimer = setTimeout(commitMemo, 500);
};
$("edit").addEventListener("close", () => {
  commitMemo();
  commitEdit();
  editing = null;
});
addEventListener("pagehide", () => {
  commitMemo();
  commitEdit();
});
$("edit-form").onsubmit = (e) => {
  e.preventDefault();
  $("edit").close();
};
// トーストは編集の画面の後ろに隠れるので、ボタンの文字で知らせる
$("e-copy").onclick = async () => {
  const text = $("e-title").value.trim();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    $("e-title").select();
    document.execCommand("copy");
  }
  $("e-copy").textContent = "コピーしました";
  setTimeout(() => { $("e-copy").textContent = "コピー"; }, 1500);
};
$("e-close").onclick = () => $("edit").close();
$("edit").onclick = (e) => e.target === $("edit") && $("edit").close();
$("e-delete").onclick = () => {
  commitMemo();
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

const isBusy = (res) => res.status === 429 || res.status >= 500;
// いつも1件ずつ、前の応答から1秒空けて尋ねる。裏で調べている分は、画面からの検索に譲る
let line = Promise.resolve();
let quiet = null;
async function askNdl(plan, control, limit = 0) {
  if (control !== quiet) quiet?.abort();
  const before = line;
  let leave;
  line = new Promise((ok) => { leave = ok; });
  await before;
  if (control.signal.aborted) {
    leave();
    throw new Error("取りやめ");
  }
  const timer = limit && setTimeout(() => control.abort(), limit);
  try {
    return await fetchNdl(plan, control.signal);
  } finally {
    clearTimeout(timer);
    setTimeout(leave, 1000);
  }
}

async function fetchNdl(plan, signal) {
  let res;
  let failed = 0;
  // 混んでいるときは、間を延ばしながら尋ね直す。サーバーに一時保存された応答には、ブラウザーで読めないものがある。
  // 失敗したら、件数を1つ減らした別のURLで尋ね直して、それを避ける
  for (const wait of [3000, 5000, 8000, 12000, 0]) {
    try {
      res = await fetch(searchUrl(plan, 200 - failed), { signal, referrerPolicy: "no-referrer" });
      if (!isBusy(res) || !wait) break;
    } catch (err) {
      if (signal.aborted || navigator.onLine === false || ++failed > 2) throw err;
      await sleep(1000);
      continue;
    }
    await sleep(wait, signal);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = new DOMParser().parseFromString(await res.text(), "text/xml");
  if (xml.querySelector("parsererror")) throw new Error("読み取れない応答");
  const get = (node, tag) => node.getElementsByTagNameNS("*", tag)[0]?.textContent.trim() ?? "";
  return [...xml.getElementsByTagName("item")].map((item) => {
    const [names, kana] = ["creator", "creatorTranscription"].map((tag) => [...item.getElementsByTagNameNS("*", tag)].map((node) => cleanAuthor(node.textContent)));
    // 数が違うときは、どの名前の読みか分からない
    const people = names.length === kana.length ? names.map((name, i) => [name, kana[i]]) : [];
    return {
      title: [get(item, "title"), get(item, "volume")].filter(Boolean).join(" "),
      author: pickAuthor(get(item, "creator"), get(item, "description").match(/責任表示：(.*?)<\/li>/)?.[1]),
      issued: get(item, "issued"),
      year: get(item, "issued").match(/\d{4}/)?.[0] ?? "",
      yomi: get(item, "titleTranscription"),
      authorYomi: people[0]?.[1] ?? "",
      people,
      series: get(item, "seriesTitle"),
      ndc: [...item.getElementsByTagNameNS("*", "subject")].find((s) => /NDC/.test(s.getAttribute("xsi:type")))?.textContent.trim() ?? "",
    };
  });
}

// ---- 登録 ----

const SHOWN = 100;
let suggest = null;
let suggestTimer;
// 候補が並び替わった時刻。直後に押された行は、押そうとした本と違うことがある
let movedAt = 0;

// ---- 検索の履歴 ----

const HISTORY = `${KEY}.searches`;
let searches = [];
try {
  searches = readSearches(JSON.parse(localStorage.getItem(HISTORY)));
} catch { /* 読めないときは空から始める */ }
// 入力の途中で残した条件。続きを入れたら入れ替える
let draft = null;

function saveSearches() {
  try {
    localStorage.setItem(HISTORY, JSON.stringify(searches));
  } catch { /* 履歴は残らなくても、ほかの動きに影響しない */ }
}

function remember(want) {
  // 記号だけの条件は残さない
  if (!/[\p{L}\p{N}]/u.test(want.title + want.author) && !want.genre) return;
  searches = addSearch(searches, want, draft);
  draft = searches[0];
  saveSearches();
  drawSearches();
}

function starButton(button, search) {
  const on = Boolean(search?.star);
  button.textContent = on ? "★" : "☆";
  button.setAttribute("aria-pressed", on);
  button.onclick = () => {
    search.star = !search.star;
    saveSearches();
    drawSearches();
  };
  return button;
}

// 入力が空のときは履歴を、あるときは候補の上のボタンを出す
function drawSearches() {
  const want = wanted();
  const empty = !want.title && !want.author && !want.genre;
  $("h-list").hidden = !empty;
  $("h-list").replaceChildren(...[...searches.filter((s) => s.star), ...searches.filter((s) => !s.star)].map((s) => {
    const words = [s.title, s.author, s.genre].filter(Boolean);
    const open = () => {
      $("a-title").value = s.title;
      $("a-author").value = s.author;
      $("a-genre").value = s.genre;
      $("a-save").disabled = !s.title;
      draft = null;
      runSuggest();
    };
    const star = el("button", { className: "star", type: "button" });
    star.setAttribute("aria-label", `お気に入り：${words.join(" ")}`);
    return el("li", {}, el("button", { className: "name", type: "button", onclick: open }, el("span", {}, words.join("　"))), starButton(star, s));
  }));
  const now = !empty && !suggest && findSearch(searches, want);
  $("s-star").hidden = !now;
  $("s-new").hidden = !now || !want.author || Boolean(want.title);
  if (now) starButton($("s-star"), now);
}

// 去年からの本を国立国会図書館サーチに尋ね、履歴と一緒に残す
$("s-new").onclick = async () => {
  const want = wanted();
  const search = findSearch(searches, want);
  if (!search) return;
  clearTimeout(suggestTimer);
  const control = new AbortController();
  suggest = control;
  const timer = setTimeout(() => control.abort(), 90000);
  drawSearches();
  $("s-cap").textContent = "検索中…";
  let failed = false;
  try {
    const items = await askNdl({ author: want.author, from: `${new Date().getFullYear() - 1}-01` }, control);
    const genres = await askLibrary("guess", items);
    const all = items.map((it, i) => ({ ...it, genres: genres?.[i] ?? null }));
    const { rest } = arrange(all, { author: want.author });
    const month = (it) => { const [y, m = 0] = it.issued.match(/\d+/g) ?? [0]; return y * 100 + Number(m); };
    search.found = rest.filter((it) => !want.genre || it.genres?.includes(want.genre)).sort((a, b) => month(b) - month(a)).slice(0, 50).map(({ people, ...it }) => it);
    search.foundAt = Date.now();
    saveSearches();
  } catch {
    failed = true;
  } finally {
    clearTimeout(timer);
  }
  if (suggest !== control) return;
  suggest = null;
  if (!failed) await runSuggest();
  else {
    $("s-cap").textContent = navigator.onLine === false ? "オフラインです" : "検索できませんでした";
    drawSearches();
  }
};

function wanted() {
  return { title: $("a-title").value.trim(), author: $("a-author").value.trim(), genre: $("a-genre").value };
}

function clearSuggest() {
  clearTimeout(suggestTimer);
  suggest?.abort();
  suggest = null;
  $("s-cap").textContent = "";
  $("s-list").replaceChildren();
  drawSearches();
}

async function runSuggest() {
  const want = wanted();
  clearSuggest();
  if (!want.genre && !want.title && [...want.author].length < 2) return;
  const control = new AbortController();
  suggest = control;
  const timer = setTimeout(() => control.abort(), 90000);
  const cap = (text) => { $("s-cap").textContent = text; };
  cap("検索中…");
  const kept = await askLibrary("search", want);
  if (suggest !== control) return;
  // 前に探した新刊は、発行の年と月を付けて先に出す
  const fresh = want.title ? [] : findSearch(searches, want)?.found ?? [];
  const all = [...fresh, ...(kept?.items ?? []).filter((it) => !findSame(fresh, it))];
  $("s-list").replaceChildren(...all.map(suggestRow));
  // 本データで足りるときは、国立国会図書館サーチに尋ねない
  const isSame = kept?.best === 4 && kept.items.some((it) => loose(it.title) === loose(want.title)
    && (!want.author || [it.author, it.authorYomi].some((n) => sound(n).includes(sound(want.author)))));
  if (want.genre || (want.title ? isSame : kept?.best >= 2) || Math.max([...want.title].length, [...want.author].length) < 2) {
    clearTimeout(timer);
    suggest = null;
    cap(!all.length ? "候補がありません" : fresh.length || kept.best >= 1 ? "候補" : "もしかして");
    if (all.length) remember(want);
    return;
  }
  let result = arrange(all, want);
  const plans = searchPlans(want);
  try {
    // 似た題名が本データにあれば、入力どおりの題名と、その書き方違いだけを確かめる
    const isSpelling = (p, i) => !i || !want.author && sound(p.title) === sound(want.title);
    for (const plan of all.length ? plans.filter(isSpelling) : plans) {
      const items = await askNdl(plan, control);
      const genres = await askLibrary("guess", items);
      if (suggest !== control) return;
      all.push(...items.map((it, i) => ({ ...it, genres: genres?.[i] ?? null })));
      result = arrange(all, want);
      if ($("s-list").childElementCount) movedAt = Date.now();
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
    remember(want);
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
    if (Date.now() - movedAt < 600) return;
    if (findSame(books, item)) {
      toast("登録済みです");
      return;
    }
    const undo = addBooks([{ ...item, looked: true }]);
    draw();
    toast(`登録：${item.title}`, () => {
      undo();
      draw();
    });
  };
  button.onclick = add;
  draw();
  return el("li", {}, el("button", { className: "name", type: "button", onclick: add }, name(item, [item.issued, item.genres?.join("・")].filter(Boolean).join("　"))), button);
}

$("a-genre").append(new Option("", ""), ...GENRES.map((g) => new Option(g, g)));
for (const id of ["a-title", "a-author", "a-genre"]) {
  $(id).addEventListener("input", () => {
    const want = wanted();
    $("a-save").disabled = !want.title;
    if (!want.title && !want.author && !want.genre) draft = null;
    clearSuggest();
    suggestTimer = setTimeout(runSuggest, 700);
  });
}
$("add-form").onsubmit = (e) => {
  e.preventDefault();
  document.activeElement?.blur();
  runSuggest();
};
$("a-save").onclick = () => {
  const { genre, ...item } = wanted();
  if (!item.title) return;
  if (genre) Object.assign(item, { genres: [genre], tagged: true });
  if (findSame(books, item)) {
    toast("登録済みです");
    return;
  }
  toast("登録しました", addBooks([item]));
  $("add-form").reset();
  draft = null;
  $("a-save").disabled = true;
  clearSuggest();
};

// ---- まとめて登録 ----

const DRAFT = `${KEY}.draft`;
const AS = [["wanted", "ほしい本"], ["waiting", "積読"], ["read", "読了"]];
// 書きかけの行。アプリを閉じても残す
let rows = [];

const isFilled = (row) => Boolean(row.title.trim() || row.author.trim());

function saveDraft() {
  try {
    const kept = rows.filter(isFilled).map(({ title, author, memo, as, auto }) => ({ title, author, memo, as, auto }));
    if (kept.length) localStorage.setItem(DRAFT, JSON.stringify(kept));
    else localStorage.removeItem(DRAFT);
  } catch { /* 書きかけは残らなくても、登録はできる */ }
}

function showBulk(on) {
  // 端末の「戻る」で、登録の画面に戻れるようにする
  if (on && !history.state?.bulk) history.pushState({ bulk: true }, "");
  $("bulk").hidden = !on;
  $("add-form").hidden = on;
  $("s-line").hidden = on;
  $("h-list").classList.toggle("off", on);
  $("b-memo").hidden = true;
  // 戻ったときは、残っている入力で探し直す
  if (on) {
    clearSuggest();
    drawBulk();
    settleRows(rows.filter((r) => !r.settled));
  } else runSuggest();
}

// 登録した本と、ほかの行にある著者
function ownAuthors(but) {
  return [...new Set([...books, ...rows.filter((r) => r !== but && r.settled)].map((b) => b.author.trim()).filter(Boolean))];
}

// 冊数・重なり・最後の空の行をそろえる
function drawBulk() {
  if (!rows.length || isFilled(rows.at(-1))) {
    const as = $("b-as").value === "mixed" ? rows.at(-1)?.as : $("b-as").value;
    addRow({ as });
  }
  const seen = [];
  for (const row of rows) {
    const item = { title: row.title.trim(), author: row.author.trim() };
    const text = !item.title ? "" : findSame(books, item) ? "登録済み" : findSame(seen, item) ? "同じ本があります" : "";
    row.skip = !item.title || Boolean(text);
    row.view.note.classList.toggle("busy", !text && /検索中|順番待ち/.test(row.state));
    row.view.note.textContent = text || row.state || row.extra?.genres?.join("・") || "";
    row.view.as.value = row.as;
    row.view.remove.hidden = !isFilled(row);
    if (item.title) seen.push(item);
  }
  const filled = rows.filter(isFilled);
  if (filled.length) $("b-as").value = filled.every((r) => r.as === filled[0].as) ? filled[0].as : "mixed";
  const n = rows.filter((r) => !r.skip).length;
  $("b-next").textContent = n ? `${n}冊を登録` : "登録";
  $("b-next").disabled = !n;
  $("b-clear").hidden = !filled.length;
  saveDraft();
}

function addRow({ title = "", author = "", memo = "", as = "wanted", auto = false }) {
  // fill：著者を自動で入れてよいか。auto：著者を自動で入れたか。extra：見つけた本のジャンルと読み
  const row = { title, author, memo, as, settled: false, fill: !author, auto, extra: null, state: "", looking: "", control: null, turn: 0 };
  const input = (key, label) => el("input", {
    type: "text", value: row[key], placeholder: label, autocomplete: "off", enterKeyHint: "next", ariaLabel: label,
    oninput: (e) => {
      row[key] = e.target.value;
      Object.assign(row, { settled: false, extra: null, state: "", looking: "", fill: key === "title" && (row.auto || !row.author.trim()) });
      // 題名を直したら、前の題名に合わせて入れた著者を消す
      if (key === "title" && row.auto) row.author = row.view.author.value = "";
      row.auto = false;
      drawBulk();
      hint(row, key);
    },
    onchange: () => settleRows([row]),
    onkeydown: (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      (key === "title" && !row.author ? row.view.author : rows[rows.indexOf(row) + 1]?.view.title)?.focus();
    },
  });
  const view = row.view = {
    title: input("title", "タイトル"), author: input("author", "著者（任意）"), note: el("small"), hints: el("div", { className: "hints" }),
    as: el("select", { ariaLabel: "状態", onchange: (e) => {
      row.as = e.target.value;
      drawBulk();
    } }, ...AS.map(([value, label]) => new Option(label, value))),
  };
  const remove = el("button", { className: "star", type: "button", textContent: "×", ariaLabel: "この行を消す", onclick: () => {
    nextTurn(row);
    const i = rows.indexOf(row);
    rows.splice(i, 1);
    view.li.remove();
    drawBulk();
    toast("消しました", () => {
      rows.splice(i, 0, row);
      $("b-list").insertBefore(view.li, rows[i + 1]?.view.li ?? null);
      drawBulk();
    });
  } });
  view.remove = remove;
  view.li = el("li", { className: "entry" }, el("div", {}, view.title, remove), el("div", {}, view.author, view.as), view.note, view.hints);
  rows.push(row);
  $("b-list").append(view.li);
  return row;
}

function putRow(row, { title = row.title, author = row.author, genres = null, yomi = "", authorYomi = "" }) {
  nextTurn(row);
  Object.assign(row, { title, author, settled: true, fill: false, auto: false, state: "", extra: genres ? { genres, yomi, authorYomi, looked: Boolean(yomi) } : null });
  // 同じ値を入れ直すと、文字の変換が途切れる
  if (row.view.title.value !== title) row.view.title.value = title;
  if (row.view.author.value !== author) row.view.author.value = author;
}

function drawHints(row, items) {
  row.view.hints.replaceChildren(...items.map((item) => el("button", {
    type: "button",
    // 押しても入力欄から離れたことにしない
    onmousedown: (e) => e.preventDefault(),
    onclick: () => {
      putRow(row, item);
      row.auto = Boolean(item.title);
      drawHints(row, []);
      drawBulk();
    },
  }, item.title ? name(item) : item.author)));
}

// 行の前の検索をやめ、新しい番号を返す。番号が変わった検索の結果は使わない
function nextTurn(row) {
  row.control?.abort();
  return ++row.turn;
}

// 入力の途中で、題名か著者の候補を出す
async function hint(row, key) {
  const turn = nextTurn(row);
  await sleep(250);
  if (row.turn !== turn) return;
  const word = row[key].trim();
  let items = [];
  if (key === "author" && word) items = (await askLibrary("authors", { name: word, own: ownAuthors(row) }) ?? []).map((author) => ({ author }));
  if (key === "title" && [...word].length > 1) items = (await askLibrary("search", { title: word, author: row.author.trim() }))?.items ?? [];
  if (row.turn !== turn) return;
  // 同じ題名の本があれば、その場で著者とジャンルを入れる
  const own = ownAuthors(row);
  const worth = (it) => 2 * own.includes(it.author) + Boolean(it.genres?.some((g) => g.endsWith("小説")));
  const [hit] = key === "title" && row.fill ? items.filter((it) => normalize(it.title) === normalize(word)).sort((a, b) => worth(b) - worth(a)) : [];
  if (hit) {
    row.author = row.view.author.value = hit.author;
    Object.assign(row, { auto: true, extra: { genres: hit.genres, yomi: hit.yomi, authorYomi: hit.authorYomi, looked: Boolean(hit.yomi) } });
    items = items.filter((it) => it !== hit);
    drawBulk();
  }
  drawHints(row, items.slice(0, 4));
  if (hit || key !== "title" || !row.fill || [...word].length < 2) return;
  // 本データになければ、入力欄を離れなくても、手が止まったら探しに行く
  await sleep(1000);
  if (row.turn !== turn) return;
  row.looking = word;
  lookUpRow(row);
  drawBulk();
}

// 題名と著者を分け、著者の書き方をそろえる。決められないときは候補を出す
async function settleRows(list) {
  const asked = list.filter((r) => r.title.trim());
  const isLooking = (r) => r.fill && r.looking === r.title.trim();
  if (!asked.length) return;
  const turns = asked.map((r) => (isLooking(r) ? r.turn : nextTurn(r)));
  const found = await askLibrary("settle", { items: asked.map((r) => ({ title: r.title.trim(), author: r.author.trim(), fill: r.fill, auto: r.auto })), own: ownAuthors(asked.length === 1 ? asked[0] : null) });
  asked.forEach((row, i) => {
    if (row.turn !== turns[i]) return;
    // 入力の途中で始めた検索は、本データから何も分からなければそのまま続ける
    if (isLooking(row) && !(found && (found[i].author || found[i].title !== row.title.trim() || found[i].cuts?.length))) return;
    const { fill, auto, author } = row;
    if (found) putRow(row, found[i]);
    row.settled = true;
    row.auto = auto || fill && row.author !== author;
    if (fill && !row.author) lookUpRow(row, found?.[i].cuts);
    if (!found) return;
    row.looking = "";
    const hints = [...found[i].maybe.filter((author) => author !== row.author).map((author) => ({ author })), ...(found[i].cuts ?? [])];
    if (hints.length || row.author && !auto) drawHints(row, hints);
  });
  drawBulk();
}

// 本データにない題名を、国立国会図書館サーチに1冊ずつ尋ねて、著者とジャンルを入れる。尋ね方は、ふだんの検索と同じ
let asking = Promise.resolve();
let waiting = 0;
function lookUpRow(row, cuts = []) {
  const turn = row.turn;
  const title = row.title.trim();
  const control = row.control = new AbortController();
  const parts = titleParts(title);
  const say = (state) => {
    if (row.turn !== turn) return;
    row.state = state;
    drawBulk();
  };
  const put = (typed, [best, ...others]) => {
    putRow(row, { ...best, title: typed });
    row.auto = true;
    drawHints(row, others.slice(0, 3).map((it) => ({ ...it, title: typed })));
  };
  waiting++;
  row.state = waiting > 1 ? "順番待ち" : "検索中…";
  asking = asking.then(async () => {
    const all = [];
    for (const plan of [...cuts, ...searchPlans({ title: withoutVolume(title) })]) {
      if (row.turn !== turn) return;
      say("検索中…");
      const items = await askNdl({ ...plan, title: withoutVolume(plan.title) }, control, 60000);
      const genres = await askLibrary("guess", items);
      if (row.turn !== turn) return;
      const found = items.map((it, i) => ({ ...it, genres: genres?.[i] ?? null })).filter((it) => it.author);
      const own = ownAuthors(row);
      const typed = plan.author ? plan.title : title;
      const same = sameBooks(found, typed, own);
      if (same.length) {
        // 書き方が違うときは、本の題名に直す
        const real = withoutVolume(same[0].title.split(/ [:=;] /)[0]);
        const isTyped = withoutVolume(typed) !== typed || normalize(real) === normalize(typed);
        return put(isTyped ? typed : real, same);
      }
      // 副題を除いた題名は、著者が1人に決まるときだけ使う
      const short = parts.includes(plan.title) ? sameBooks(found, plan.title, own) : [];
      if (short.length === 1) return put(title, short);
      all.push(...found);
      if (arrange(all, { title }).enough) break;
    }
    if (row.turn !== turn) return;
    const { items } = arrange(all, { title });
    if (items.length) drawHints(row, items.slice(0, 4));
    say(items.length || row.view.hints.childElementCount ? "同じ題名は見つかりません" : "見つかりません");
  }).catch(() => say(navigator.onLine === false ? "オフラインです" : "検索できませんでした")).finally(() => {
    waiting--;
    if (rows.includes(row)) drawBulk();
  });
}

function setRows(items) {
  for (const row of rows) {
    nextTurn(row);
    row.view.li.remove();
  }
  rows = [];
  for (const it of items) addRow(it);
}

$("to-bulk").onclick = () => showBulk(true);
$("b-back").onclick = () => (history.state?.bulk ? history.back() : showBulk(false));
addEventListener("popstate", () => $("bulk").hidden || showBulk(false));
$("b-paste").onclick = () => {
  $("b-memo").hidden = !$("b-memo").hidden;
  if (!$("b-memo").hidden) $("b-text").focus();
};
$("b-read").onclick = () => {
  const items = parseLines($("b-text").value);
  if (!items.length) return;
  const as = $("b-as").value === "mixed" ? "wanted" : $("b-as").value;
  const kept = rows.filter(isFilled);
  setRows([...kept, ...items.map((it) => ({ ...it, as }))]);
  $("b-text").value = "";
  $("b-memo").hidden = true;
  drawBulk();
  settleRows(rows.slice(kept.length));
};
$("b-clear").onclick = () => {
  const before = rows.filter(isFilled);
  setRows([]);
  drawBulk();
  toast("消しました", () => {
    setRows([...before, ...rows.filter(isFilled)]);
    drawBulk();
  });
};
$("b-as").onchange = () => {
  const before = rows.map((row) => [row, row.as]);
  const isMixed = new Set(rows.filter(isFilled).map((r) => r.as)).size > 1;
  for (const row of rows) row.as = $("b-as").value;
  drawBulk();
  // 1冊ずつ選んだ状態を消したときは、戻せるようにする
  if (isMixed) toast("すべて変えました", () => {
    for (const [row, as] of before) row.as = as;
    drawBulk();
  });
};
$("bulk").onsubmit = async (e) => {
  e.preventDefault();
  // 読み解く間に直した行が、そのまま登録されないようにする
  $("bulk").inert = true;
  await settleRows(rows.filter((r) => !r.settled)).finally(() => { $("bulk").inert = false; });
  drawBulk();
  const items = rows.filter((r) => !r.skip).map((r) => ({ ...r.extra, title: r.title.trim(), author: r.author.trim(), memo: r.memo, bought: r.as !== "wanted", read: r.as === "read" }));
  if (!items.length) return;
  const undo = addBooks(items);
  // 保存できなかったときは、入れた行を残す
  if (saveFailed) {
    undo();
    toast("");
    return;
  }
  const before = rows.filter(isFilled);
  setRows([]);
  $("b-as").value = "wanted";
  drawBulk();
  showBulk(false);
  if (history.state?.bulk) history.back();
  // 登録した本が、絞り込みで隠れないようにする
  for (const id of ["query", "genre", "author"]) $(id).value = "";
  $("state").value = "all";
  render();
  show("list");
  toast(`${items.length}冊を登録しました`, () => {
    undo();
    setRows([...before, ...rows.filter(isFilled)]);
    drawBulk();
  });
};

try {
  const kept = JSON.parse(localStorage.getItem(DRAFT));
  const text = (v) => (typeof v === "string" ? v : "");
  if (Array.isArray(kept)) setRows(kept.filter(Boolean).map((r) => ({ title: text(r.title), author: text(r.author), memo: text(r.memo), as: AS.some(([v]) => v === r.as) ? r.as : "wanted", auto: r.auto === true })));
} catch { /* 読めないときは空から始める */ }

// ---- 読み ----

// 手で登録した本も、かなで探せるように、題名と著者の読みを1冊ずつゆっくり調べる
async function lookUpReadings() {
  for (;;) {
    await sleep(8000);
    if (document.hidden || navigator.onLine === false || suggest || editing || waiting) continue;
    const book = books.find((b) => !b.looked) ?? findUnasked(books);
    if (!book) continue;
    const control = quiet = new AbortController();
    try {
      if (book.looked) {
        // 本の書誌に読みがないときは、同じ著者のほかの本から取る
        const items = await askNdl({ author: book.author }, control, 60000);
        const [, authorYomi = ""] = items.flatMap((it) => it.people).find(([name, kana]) => kana && sound(name) === sound(book.author)) ?? [];
        for (const b of books) if (normalize(b.author) === normalize(book.author)) Object.assign(b, { asked: true, authorYomi: b.authorYomi || authorYomi });
        save();
        continue;
      }
      const items = await askNdl({ title: withoutVolume(book.title), author: book.author }, control, 60000);
      const same = items.filter((it) => it.yomi && normalize(it.title.split(" : ")[0]) === normalize(book.title));
      const [only, other] = sameBooks(items, book.title);
      // 著者の読みとジャンルは、著者が同じか、著者を入れていない本で同じ題名の著者が1人だけのときに使う
      const hit = same.find((it) => sound(it.author) === sound(book.author)) ?? (!book.author && only && !other ? same[0] : undefined);
      const now = books.find((b) => b.id === book.id);
      const [genres] = (hit && !now?.genres && await askLibrary("guess", [{ ...hit, author: hit.author || book.author }])) || [];
      if (now?.title !== book.title || now.author !== book.author) continue;
      if (genres?.length) now.genres = genres;
      Object.assign(now, { looked: true, yomi: (hit ?? same[0])?.yomi || now.yomi, authorYomi: hit?.authorYomi || now.authorYomi });
      // 著者を入れずに登録した本は、同じ題名の本の著者が1人だけなら入れる
      if (!now.author && only && !other) Object.assign(now, { author: only.author, authorYomi: only.authorYomi });
      save();
    } catch {
      // 混雑や通信の不調が続かないよう、間を空ける
      await sleep(120000);
    } finally {
      quiet = null;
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

function chooseColor(id) {
  const key = setColor(id);
  for (const radio of $("colors").querySelectorAll("input")) radio.checked = radio.value === key;
  try {
    localStorage.setItem(BG, key);
  } catch { /* 次に開いたときは白に戻る */ }
}

const color = setColor(storedColor());
$("colors").append(...COLORS.map(([id, label, code]) => {
  const radio = el("input", { type: "radio", name: "bg", value: id, checked: id === color, onchange: () => chooseColor(id) });
  const swatch = el("span", { className: "swatch" });
  swatch.style.background = code;
  return el("label", {}, radio, swatch, label);
}));

// ---- バックアップ ----

// 一覧の検索欄か、登録のタイトル欄に合言葉を入れると開く
for (const field of [$("query"), $("a-title")]) field.addEventListener("input", () => {
  if (!["@backup", "@バックアップ"].includes(field.value.normalize("NFKC").trim().toLowerCase())) return;
  field.value = "";
  $("a-save").disabled = true;
  clearSuggest();
  render();
  $("k-text").value = $("k-msg").textContent = "";
  $("k-all").checked = false;
  $("k-before").hidden = !beforeRestore();
  $("k-broken").hidden = !brokenKeys().length;
  $("backup").showModal();
  document.activeElement?.blur();
});

// 復元で入れ替える前の内容を1つだけ残し、後からでも戻せるようにする
const BEFORE = `${KEY}.before`;
function beforeRestore() {
  try {
    return localStorage.getItem(BEFORE);
  } catch {
    return null;
  }
}
$("k-before").onclick = () => {
  $("k-text").value = beforeRestore();
  $("k-msg").textContent = "「復元」を押すと戻ります";
};

const backupText = () => packBackup($("k-all").checked ? { books, searches, color: document.documentElement.dataset.bg } : { books });
$("k-copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(backupText());
    $("k-msg").textContent = `${books.length}冊をコピーしました`;
  } catch {
    // コピーを許されないときは、欄に出して手で選べるようにする
    $("k-text").value = backupText();
    $("k-text").select();
    $("k-msg").textContent = "欄の文章をコピーしてください";
  }
};
$("k-save").onclick = () => {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("");
  const href = URL.createObjectURL(new Blob([backupText()], { type: "text/plain" }));
  el("a", { href, download: `honmemo-${day}.txt` }).click();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
  $("k-msg").textContent = `${books.length}冊を保存しました`;
};
$("k-file").onchange = async () => {
  const [file] = $("k-file").files;
  if (file) $("k-text").value = await file.text();
  $("k-file").value = "";
};
$("k-show").onclick = () => {
  $("k-text").value = localStorage.getItem(brokenKeys().sort().at(-1));
  $("k-text").select();
};
$("k-forget").onclick = () => {
  if (!confirm("読み取れなかった記録を消しますか？")) return;
  for (const key of brokenKeys()) localStorage.removeItem(key);
  $("k-broken").hidden = true;
  render();
};
$("k-close").onclick = () => $("backup").close();
$("k-form").onsubmit = (e) => {
  e.preventDefault();
  const data = readBackup($("k-text").value);
  if (!data) {
    $("k-msg").textContent = "読み取れませんでした";
    return;
  }
  const more = data.searches ? "検索の履歴も入れ替わります。" : "";
  const lost = data.lost ? `（読み取れない${data.lost}冊は入りません）` : "";
  if (books.length && !confirm(`今の${books.length}冊を、${data.books.length}冊に入れ替えますか？${more}${lost}`)) return;
  // 入れ替えると決めたので、読めなかった記録は残さなくてよい
  unread = null;
  const before = { books, searches, color: document.documentElement.dataset.bg };
  const put = (state) => {
    books = state.books;
    searches = state.searches ?? searches;
    draft = null;
    saveSearches();
    drawSearches();
    chooseColor(state.color ?? before.color);
    save();
    linkBooks();
  };
  try {
    if (books.length) localStorage.setItem(BEFORE, packBackup({ books, searches, color: before.color }));
  } catch { /* 残せなくても、直後の「元に戻す」は使える */ }
  put(data);
  $("backup").close();
  show("list");
  toast(`${books.length}冊に入れ替えました`, () => put(before));
};

// ---- 全体 ----

addEventListener("storage", (e) => {
  // 保存できていない本があるときは、読み直すと失われる
  if (e.key !== KEY || saveFailed) return;
  books = load();
  // 開いたままの古い内容で上書きしないよう、編集を閉じる
  editing = null;
  $("edit").close();
  render();
});

show("list");
render();
drawSearches();
linkBooks();
lookUpReadings();

// 前に戻ったときに新しい版を確かめる。新しい版に切り替わったら、入力や操作の途中でないときに読み直す
if ("serviceWorker" in navigator && isSecureContext) {
  const worker = navigator.serviceWorker;
  const hadOld = Boolean(worker.controller);
  let isOld = false;
  const isInUse = () => saveFailed || suggest || waiting || !$("toast").hidden || document.querySelector("dialog[open]") || !$("bulk").hidden
    || [$("query"), $("a-title"), $("a-author"), $("a-genre"), $("b-text")].some((field) => field.value) || scrollY > 0;
  const refresh = () => isOld && !isInUse() && location.reload();
  worker.register("sw.js").then((reg) => document.addEventListener("visibilitychange", () => {
    if (!document.hidden) reg.update().catch(() => {});
    refresh();
  })).catch(() => {});
  worker.addEventListener("controllerchange", () => {
    isOld = hadOld;
    refresh();
  });
  // 操作が終わったところでも確かめる
  new MutationObserver(refresh).observe($("toast"), { attributeFilter: ["hidden"] });
  document.querySelector("nav")?.addEventListener("click", () => setTimeout(refresh));
}
