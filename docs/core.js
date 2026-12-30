// 画面に依存しない処理。tests/core.test.mjs から検査する。

export const EMPTY = Object.freeze({ version: 1, books: [], lastBackup: 0 });

// 検索用に、表記の違い(全角半角・大文字小文字・ひらがなカタカナ・空白・記号)をそろえる
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・,、。.'"「」『』()[\]〈〉《》【】!?:;~〜\-‐–—]/g, "");
}

export function words(query) {
  return String(query ?? "").normalize("NFKC").split(/\s+/).map(normalize).filter(Boolean);
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function makeBook(fields, now = Date.now()) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const time = (v) => (Number.isFinite(v) && v > 0 ? v : now);
  return {
    id: typeof fields.id === "string" && fields.id ? fields.id : newId(),
    title: text(fields.title),
    author: text(fields.author),
    publisher: text(fields.publisher),
    year: text(fields.year),
    yomi: text(fields.yomi),
    memo: typeof fields.memo === "string" ? fields.memo : "",
    bought: fields.bought === true,
    read: fields.read === true,
    createdAt: time(fields.createdAt),
    updatedAt: time(fields.updatedAt),
  };
}

// bought / read は "all" | "yes" | "no"
export function selectBooks(books, { query = "", bought = "all", read = "all", sort = "new" } = {}) {
  const terms = words(query);
  const match = (value, want) => want === "all" || value === (want === "yes");
  const found = books.filter((b) => {
    if (!match(b.bought, bought) || !match(b.read, read)) return false;
    if (!terms.length) return true;
    const fields = [b.title, b.yomi, b.author, b.publisher, b.memo].map(normalize);
    return terms.every((t) => fields.some((f) => f.includes(t)));
  });
  const ja = new Intl.Collator("ja", { numeric: true });
  const key = (b) => b.yomi || b.title;
  const order = {
    new: (a, b) => b.createdAt - a.createdAt,
    title: (a, b) => ja.compare(key(a), key(b)),
    // 著者のない本は最後に置く
    author: (a, b) => !a.author - !b.author || ja.compare(a.author, b.author) || ja.compare(key(a), key(b)),
  };
  return found.sort(order[sort] ?? order.new);
}

// 同じ題名で、著者が同じかどちらかが空なら同じ本とみなす
export function findSame(books, { title, author }) {
  const t = normalize(title);
  const a = normalize(author);
  if (!t) return undefined;
  return books.find((b) => {
    if (normalize(b.title) !== t) return false;
    const other = normalize(b.author);
    return !a || !other || a === other;
  });
}

// メモ帳の文章を1行1冊として読む。「題名 / 著者 / メモ」の区切りにも対応する
export function parseLines(text) {
  const result = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw
      .replace(/^[\s\u3000]+|[\s\u3000]+$/g, "")
      .replace(/^(?:[-*•‣◦・●○◎■□◆◇★☆▪▫✓✔✅☑☐☒→]\uFE0F?|\[[ xX]?\])[\s\u3000]*/u, "")
      .replace(/^(?:[0-9\uFF10-\uFF19]{1,3}(?:[)）、．]|\.(?![0-9]))|[(（][0-9\uFF10-\uFF19]{1,3}[)）]|[①-⑳])[\s\u3000]*/u, "")
      .trim();
    if (!line) continue;
    const parts = line.split(/\t+|[\s\u3000]+[/／|｜][\s\u3000]+/).map((s) => s.trim());
    let [title, author = "", ...memo] = parts;
    const quoted = title.match(/^『([^』]+)』[\s\u3000]*(.*)$/);
    if (quoted) {
      title = quoted[1].trim();
      if (quoted[2] && author) memo.unshift(quoted[2]);
      else if (quoted[2]) author = quoted[2];
    }
    if (title) result.push({ title, author, memo: memo.filter(Boolean).join(" / ") });
  }
  return result;
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("バックアップのファイルではないようです。");
  }
  if (data?.app !== "reading-list" || !Array.isArray(data.books)) {
    throw new Error("バックアップのファイルではないようです。");
  }
  return data.books.filter((b) => b && typeof b === "object").map((b) => makeBook(b)).filter((b) => b.title);
}

export function makeBackup(books, now = Date.now()) {
  return JSON.stringify({ app: "reading-list", version: 1, savedAt: new Date(now).toISOString(), books }, null, 1);
}

// 今ある本は消さない。同じ本は、後から直した方を残す
export function mergeBooks(current, incoming) {
  const map = new Map(current.map((b) => [b.id, b]));
  let added = 0;
  let updated = 0;
  for (const b of incoming) {
    const old = map.get(b.id);
    if (!old) {
      map.set(b.id, b);
      added++;
    } else if (b.updatedAt > old.updatedAt) {
      map.set(b.id, b);
      updated++;
    }
  }
  return { books: [...map.values()], added, updated };
}

// 「宮部, みゆき, 1960-」→「宮部みゆき」、「Christie, Agatha, 1890-1976」→「Agatha Christie」
export function cleanAuthor(name) {
  const parts = String(name ?? "")
    .split(/[,，／]/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:active |approximately |ca\. ?)?\d{3,4}\??\s*(?:-|$)/.test(s));
  if (parts.length < 2) return parts[0] ?? "";
  return /^[\u0000-\u024F\s]+$/.test(parts.join("")) ? `${parts[1]} ${parts[0]}` : parts.join("");
}

export function searchUrl({ title = "", author = "", keyword = "", from = "" }) {
  const p = new URLSearchParams({ mediatype: "books", dpid: "iss-ndl-opac", cnt: "60" });
  if (title.trim()) p.set("title", title.trim());
  if (author.trim()) p.set("creator", author.trim());
  if (keyword.trim()) p.set("any", keyword.trim());
  if (/^\d{4}$/.test(from)) p.set("from", from);
  return `https://ndlsearch.ndl.go.jp/api/opensearch?${p}`;
}

// 版違いを1件にまとめ、探した題名に近い順、新しい順に並べる
export function arrangeResults(items, title = "") {
  const seen = new Map();
  for (const it of items) {
    if (!it.title) continue;
    const key = `${normalize(it.title)}|${normalize(it.author)}`;
    const old = seen.get(key);
    if (!old || it.year > old.year) seen.set(key, it);
  }
  const want = normalize(title);
  const rank = (it) => {
    if (!want) return 0;
    const t = normalize(it.title);
    const y = normalize(it.yomi);
    if (t === want || y === want) return 0;
    if (t.startsWith(want) || y.startsWith(want)) return 1;
    return t.includes(want) || y.includes(want) ? 2 : 3;
  };
  return [...seen.values()].sort((a, b) => rank(a) - rank(b) || b.year.localeCompare(a.year));
}

export function requestText(wish) {
  return `【本さがしのお願い】\n${wish.trim()}\n\n※見つかった本は「題名 / 著者 / ひとこと」の形で、1行に1冊ずつ送ってください。`;
}
