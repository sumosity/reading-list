// 画面に依存しない処理。tests/core.test.mjs から検査する。

// tools/genres.py と同じ順にする
export const GENRES = [
  "ミステリー", "料理", "お菓子・パン", "時代・歴史", "恋愛", "ホラー", "SF", "ファンタジー", "青春", "日常もの", "純文学", "エッセイ",
  "ノンフィクション", "詩歌", "児童書", "ライトノベル", "日本の小説", "海外の小説",
];

const VARIANTS = new Map(Object.entries({
  澤: "沢", 邊: "辺", 邉: "辺", 齋: "斎", 齊: "斉", 髙: "高", 﨑: "崎", 廣: "広", 國: "国", 眞: "真", 櫻: "桜",
  龍: "竜", 濱: "浜", 嶋: "島", 嶌: "島", 壽: "寿", 惠: "恵", 學: "学", 會: "会", 藝: "芸", 靜: "静", 淺: "浅",
  瀧: "滝", 黑: "黒", 戀: "恋", 變: "変", 傳: "伝", 圓: "円", 德: "徳", 榮: "栄", 與: "与", 蟲: "虫",
}));
const SMALL = { ァ: "ア", ィ: "イ", ゥ: "ウ", ェ: "エ", ォ: "オ", ッ: "ツ", ャ: "ヤ", ュ: "ユ", ョ: "ヨ", ヮ: "ワ", ヴ: "ブ", ヂ: "ジ", ヅ: "ズ", ヲ: "オ" };

// 全角半角・大文字小文字・ひらがなカタカナ・空白・記号の違いをそろえる
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・,、。.'"「」『』()[\]〈〉《》【】!?:;~〜\-‐–—]/g, "");
}

// さらに、長音・小さいかな・旧字体の違いもそろえる。検索だけに使う
export function loose(text) {
  return normalize(text).replace(/ー/g, "").replace(/./gu, (c) => SMALL[c] ?? VARIANTS.get(c) ?? c);
}

// 「ケイ」と「ケー」、「コウ」と「コー」、「シャル」と「シュアル」、「ダイヤ」と「ダイア」、「ヴァ」と「バ」の違いもそろえる
export function sound(text) {
  return loose(text)
    .replace(/ブ([アイエオ])/g, (_, v) => ({ ア: "バ", イ: "ビ", エ: "ベ", オ: "ボ" })[v])
    .replace(/([シチジ])ユア/g, "$1ヤ")
    .replace(/イヤ/g, "イア")
    .replace(/([エケセテネヘメレゲゼデベペ])イ/g, "$1")
    .replace(/([オコソトノホモヨロゴゾドボポ])ウ/g, "$1");
}

// 「ノルウェー」と「ノルウェイ」、「セクシャル」と「セクシュアル」のように、書き方を入れ替えた題名を返す
function respell(text) {
  const plain = text.normalize("NFKC");
  return [
    plain.replace(/([エェケセテネヘメレゲゼデベペ])([ーイ])/g, (_, e, long) => e + (long === "ー" ? "イ" : "ー")),
    plain.replace(/([シチジ])(ュア|ャ(?=[ルリ]))/g, (_, s, a) => s + (a === "ャ" ? "ュア" : "ャ")),
  ].filter((t) => t !== plain);
}

// text の中で word に最も近い部分との違いの数(1文字の置き換え・抜け・余分を1とする)
export function distance(word, text) {
  const w = [...word];
  let row = w.map((_, i) => i + 1);
  let best = w.length;
  for (const c of text) {
    let diagonal = 0;
    let above = 0;
    row = row.map((left, i) => {
      above = Math.min(left + 1, above + 1, diagonal + (w[i] === c ? 0 : 1));
      diagonal = left;
      return above;
    });
    best = Math.min(best, above);
  }
  return best;
}

// 許す誤字の数。短い語は何にでも当たるので許さない
function allowed(word) {
  const n = [...word].length;
  if (n >= 7) return 2;
  if (n >= 4) return 1;
  return n === 3 && /\p{Script=Han}/u.test(word) ? 1 : 0;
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
    yomi: text(fields.yomi),
    authorYomi: text(fields.authorYomi),
    // 読みを調べ終えたか
    looked: fields.looked === true,
    // 著者の名前だけで、読みを尋ね終えたか
    asked: fields.asked === true,
    // ジャンルを画面で直したか
    tagged: fields.tagged === true,
    // null はまだ調べていないこと、空の配列はジャンルなしを表す
    genres: Array.isArray(fields.genres) ? GENRES.filter((g) => fields.genres.includes(g)) : null,
    memo: typeof fields.memo === "string" ? fields.memo : "",
    bought: fields.bought === true,
    read: fields.read === true,
    createdAt: time(fields.createdAt),
    updatedAt: time(fields.updatedAt),
  };
}

// バックアップの文章。1冊1行で、空の項目は書かない。searches がなければ本だけにする
export function packBackup({ books, searches, color }) {
  const short = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== "id" && v !== "" && v !== false));
  const lines = (list) => (list.length ? `[\n${list.map((o) => JSON.stringify(short(o))).join(",\n")}\n]` : "[]");
  const kept = searches?.map(({ title, author, genre, star }) => ({ title, author, genre, star }));
  return `{"app":"本メモ","version":1,"books":${lines(books)}${kept ? `,"color":${JSON.stringify(color)},"searches":${lines(kept)}` : ""}}`;
}

// 前後に余分な文章があっても読む。本が1冊もなければ null を返す
export function readBackup(text) {
  try {
    const data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const books = data.books.filter((b) => b && typeof b === "object").map((b) => makeBook({ ...b, id: "" })).filter((b) => b.title);
    // lost は題名がなく、読めなかった本の数
    return books.length ? { books, lost: data.books.length - books.length, searches: Array.isArray(data.searches) ? readSearches(data.searches) : null, color: data.color } : null;
  } catch {
    return null;
  }
}

const STATES = {
  all: () => true,
  wanted: (b) => !b.bought && !b.read,
  unread: (b) => !b.read,
  waiting: (b) => b.bought && !b.read,
  read: (b) => b.read,
};

const ROWS = [["あ行", "ァ-オ"], ["か行", "カ-ゴヵヶ"], ["さ行", "サ-ゾ"], ["た行", "タ-ド"], ["な行", "ナ-ノ"], ["は行", "ハ-ポ"], ["ま行", "マ-モ"], ["や行", "ャ-ヨ"], ["ら行", "ラ-ロ"], ["わ行", "ヮ-ン"], ["あ行", "ヴ"]]
  .map(([name, kana]) => [name, new RegExp(`^[${kana}]`)]);
const OTHER = "その他";

// 読みの最初の字から、五十音のどの行かを決める。かなで始まらなければ「その他」
export function rowOf(reading) {
  const text = normalize(reading);
  return ROWS.find(([, first]) => first.test(text))?.[0] ?? OTHER;
}

const ja = new Intl.Collator("ja", { numeric: true });

// 五十音順。「その他」は最後に置く
function byReading(a, b) {
  return (rowOf(a) === OTHER) - (rowOf(b) === OTHER) || ja.compare(normalize(a), normalize(b));
}

// 続けて並ぶ同じ見出しのものを、1つにまとめる
function group(list, nameOf) {
  const groups = [];
  for (const item of list) {
    const name = nameOf(item);
    if (groups.at(-1)?.name !== name) groups.push({ name, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

// 著者ごとの名前と読み。読みの分からない本には、同じ著者の別の本の読みを使う
function authorsOf(books) {
  const authors = new Map();
  for (const b of books) {
    const key = normalize(b.author);
    if (key && !authors.get(key)?.yomi) authors.set(key, { name: authors.get(key)?.name ?? b.author, yomi: b.authorYomi });
  }
  return authors;
}

// 著者の読みがどの本からも分からず、まだ尋ねていない本
export function findUnasked(books) {
  const authors = authorsOf(books);
  return books.find((b) => !b.asked && /\p{Script=Han}/u.test(b.author) && rowOf(b.author) === OTHER && !authors.get(normalize(b.author))?.yomi);
}

// groups は hits を見出しで分けたもの。タイトル順は五十音の行、著者順は著者を見出しにする
// hits は探した言葉を含む本、maybe は誤字とみなせば当てはまる本
export function selectBooks(books, { query = "", state = "all", sort = "new", genre = "", author: writer = "" } = {}) {
  const authors = authorsOf(books);
  const title = (b) => b.yomi || b.title;
  const author = (b) => authors.get(normalize(b.author));
  const reading = (b) => author(b)?.yomi || b.author;
  const order = {
    new: (a, b) => b.createdAt - a.createdAt,
    title: (a, b) => byReading(title(a), title(b)),
    // 著者のない本は最後に置く
    author: (a, b) => !author(a) - !author(b) || byReading(reading(a), reading(b)) || ja.compare(normalize(a.author), normalize(b.author)) || byReading(title(a), title(b)),
  };
  const pool = books
    .filter(STATES[state] ?? STATES.all)
    .filter((b) => (!genre || b.genres?.includes(genre)) && (!writer || normalize(b.author) === normalize(writer)))
    .sort(order[sort] ?? order.new);
  const head = { title: (b) => rowOf(title(b)), author: (b) => author(b)?.name ?? "著者なし" }[sort] ?? (() => "");
  const terms = String(query).normalize("NFKC").split(/\s+/).filter((t) => loose(t));
  if (!terms.length) return { hits: pool, maybe: [], groups: group(pool, head) };
  const hits = [];
  const maybe = [];
  for (const b of pool) {
    const fields = [b.title, b.yomi, b.author, b.authorYomi, b.memo];
    const has = (t) => [...fields, ...(b.genres ?? [])].some((f) => loose(f).includes(loose(t)) || sound(f).includes(sound(t)));
    const near = (t) => fields.some((f) => distance(loose(t), loose(f)) <= allowed(loose(t)));
    if (terms.every(has)) hits.push(b);
    else if (terms.every((t) => has(t) || near(t))) maybe.push(b);
  }
  return { hits, maybe, groups: group(hits, head) };
}

// 一覧の絞り込みに出すジャンルと著者。著者は読みの順に並べ、五十音の行で分ける
export function choices(books) {
  const authors = [...authorsOf(books).values()].map(({ name, yomi }) => ({ name, reading: yomi || name })).sort((a, b) => byReading(a.reading, b.reading));
  return {
    genres: GENRES.filter((g) => books.some((b) => b.genres?.includes(g))),
    authors: group(authors, (a) => rowOf(a.reading)).map(({ name, items }) => ({ name, items: items.map((a) => a.name) })),
  };
}

// 日本十進分類法の番号から本の形を決める。文学と料理でなければ空
export function formOf(ndc) {
  if (/^596\.6/.test(ndc)) return "お菓子・パン";
  if (/^(?:596|383\.8)/.test(ndc)) return "料理";
  if (!/^9[1-9]\d/.test(ndc)) return "";
  const kind = { 1: "詩歌", 3: "小説", 4: "エッセイ", 5: "エッセイ", 6: "ノンフィクション" };
  if (/^(?:9[4678]9|929|99[1349])/.test(ndc)) return "海外の小説";
  const form = kind[ndc[2]] ?? "";
  return form === "小説" ? (ndc[1] === "1" ? "日本の小説" : "海外の小説") : form;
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

// 登録した本に同じ著者がいれば、その書き方にそろえる
export function knownAuthor(books, author = "") {
  const word = sound(author);
  return (word && books.find((b) => sound(b.author) === word)?.author) || author;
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

// 「宮部, みゆき, 1960-」→「宮部みゆき」、「Christie, Agatha, 1890-1976」→「Agatha Christie」
export function cleanAuthor(name) {
  const parts = String(name ?? "")
    .split(/[,，／]/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:active |approximately |ca\. ?)?\d{3,4}\??\s*(?:-|$)/.test(s));
  if (parts.length < 2) return parts[0] ?? "";
  return /^[\u0000-\u024F\s]+$/.test(parts.join("")) ? `${parts[1]} ${parts[0]}` : parts.join("");
}

const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

// 書誌の著者が英字か空のときは、本に書かれた名前を使う。「アンディ・ウィアー 著,小野田和子 訳」→「アンディ・ウィアー」
export function pickAuthor(creator, said = "") {
  const name = cleanAuthor(creator);
  if (JAPANESE.test(name)) return name;
  const first = said.split(/\s*[,，]\s*/)[0].replace(/[[\]]/g, "").replace(/\s+(?:原著|原作|編著|編集|編|著|作|文|絵|画|写真|ほか|他).*$/, "").trim();
  return JAPANESE.test(first) ? first : name || first;
}

// 「題名 上」→「題名」
export function withoutVolume(title) {
  return title.replace(/\s+(?:[上中下]巻?|第?\d{1,3}巻?|前編|後編)$/, "");
}

// ---- 検索の履歴 ----

const KEPT = 15;
const wantKey = (w) => [w.title, w.author, w.genre].map((v) => normalize(v)).join("|");

export const findSearch = (list, want) => list.find((s) => wantKey(s) === wantKey(want));

// 探した条件を先頭に足す。old は書きかけの条件で、入れ替える。お気に入りは数に入れず、消さない
export function addSearch(list, want, old = null) {
  const same = findSearch(list, want);
  const entry = same ?? { title: want.title, author: want.author, genre: want.genre, star: false, found: [], foundAt: 0 };
  const rest = list.filter((s) => s !== same && (s.star || s !== old));
  let n = 0;
  return [entry, ...rest].filter((s) => s.star || ++n <= KEPT);
}

export function readSearches(data) {
  if (!Array.isArray(data)) return [];
  const text = (v) => (typeof v === "string" ? v : "");
  return data.filter((s) => s && typeof s === "object").map((s) => ({
    title: text(s.title), author: text(s.author), genre: GENRES.includes(s.genre) ? s.genre : "", star: s.star === true,
    found: (Array.isArray(s.found) ? s.found : []).filter((b) => b && typeof b.title === "string"), foundAt: Number(s.foundAt) || 0,
  })).filter((s) => s.title || s.author || s.genre);
}

export function searchUrl({ title = "", author = "", from = "" }, count = 200) {
  const p = new URLSearchParams({ mediatype: "books", dpid: "iss-ndl-opac", cnt: count });
  if (title) p.set("title", title);
  if (author) p.set("creator", author);
  if (from) p.set("from", from);
  return `https://ndlsearch.ndl.go.jp/api/opensearch?${p}`;
}

// 語を前後に分ける。誤字が1か所なら、どちらかは正しい
function halves(text) {
  const c = [...text.replace(/[\s\u3000]/g, "")];
  if (c.length < 3) return [];
  const n = Math.max(2, Math.ceil(c.length / 2));
  return [c.slice(0, n).join(""), c.slice(-n).join("")];
}

// 「題名 副題」を空白や波線で分ける。書誌に副題がない本を、題名だけで見つけるために使う。長い順に並べる
export function titleParts(title) {
  const parts = title.normalize("NFKC").split(/[\s:~〜]+/).filter((p) => [...loose(p)].length >= 3);
  return parts.length > 1 || (parts.length && loose(parts[0]) !== loose(title)) ? parts.sort((a, b) => b.length - a.length) : [];
}

// 同じ題名の本を、著者ごとに1冊ずつ返す。登録した本の著者（own）、小説、版の多い順に並べる
export function sameBooks(items, title, own = []) {
  const mine = new Set(own.map(sound));
  const want = sound(withoutVolume(title));
  const authors = new Map();
  for (const it of items) {
    if (!it.author || sound(withoutVolume(it.title.split(/ [:=;] /)[0])) !== want) continue;
    const key = sound(it.author);
    const old = authors.get(key);
    const story = formOf(it.ndc).endsWith("小説");
    if (!old) authors.set(key, { item: it, story, n: 1 });
    else {
      old.n++;
      if (story && !old.story) Object.assign(old, { item: it, story });
    }
  }
  return [...authors.values()].sort((a, b) => mine.has(sound(b.item.author)) - mine.has(sound(a.item.author)) || b.story - a.story || b.n - a.n).map((x) => x.item);
}

// 国会図書館に尋ねる条件を、試す順に並べる。近い本が十分に見つかるまで先へ進む
export function searchPlans({ title, author }) {
  if (title && author) return [{ title, author }, { title }, ...halves(title).map((h) => ({ title: h, author }))];
  const parts = titleParts(title);
  if (title) return [title, ...respell(title), ...(parts.length ? parts.slice(0, 2) : halves(title))].slice(0, 4).map((t) => ({ title: t }));
  if (author) return [{ author }, ...halves(author).map((h) => ({ author: h }))];
  return [];
}

// 2以上は探した言葉を含む。1未満は近さで、0に近いほど遠い
export function closeness(want, names) {
  const near = Math.max(measure(want, names, loose), measure(want, names, sound));
  // 副題まで入れたときは、題名だけの一致も近いとみなす
  return near < PART && titleParts(want).some((p) => names.some((n) => sound(n) === sound(p))) ? PART : near;
}
export const PART = 1.5;

function measure(want, names, even) {
  const w = even(want);
  if (!w) return 0;
  return Math.max(...names.map((name) => {
    const main = even(String(name ?? "").split(/ [:=;] /)[0]);
    const all = even(name);
    if (!all) return 0;
    if (main === w) return 4;
    if (all.startsWith(w)) return 3;
    if (all.includes(w)) return 2;
    // 短い題名が長い言葉の一部なだけのときは、足りない分も違いに数える
    const gap = Math.max(0, [...w].length - [...all].length);
    return 1 - Math.max(distance(w, all), gap) / [...w].length;
  }));
}

const NEAR = 0.6;
const PLENTY = 10;

// 探した言葉で始まる題名があるときは、字が似ているだけの題名を出さない
export function dropFar(rows) {
  return rows.some((r) => r.main >= 3) ? rows.filter((r) => r.main >= PART) : rows;
}

// 文学と料理の本、分類番号がまだ付いていない新しい本、ほかの分野の本の順に出す
function worth(it) {
  if (it.count || formOf(it.ndc ?? "")) return 3;
  if (it.ndc) return 1;
  return Number(it.year) >= new Date().getFullYear() - 1 ? 2 : 0;
}

// 版違いを1件にまとめ、近い順に並べる
//   items: 近い本  rest: 全部  found: 言葉を含む本があるか  enough: これ以上探さなくてよいか
export function arrange(items, { title = "", author = "" }) {
  const seen = new Map();
  const rows = [];
  for (const it of items) {
    const key = `${normalize(it.title)}|${normalize(it.author)}`;
    if (!it.title) continue;
    if (seen.has(key)) {
      // 文庫版だけに書かれたジャンルなども拾う
      const kept = seen.get(key);
      if (kept.genres && it.genres) kept.genres = GENRES.filter((g) => kept.genres.includes(g) || it.genres.includes(g));
      continue;
    }
    const row = { ...it };
    seen.set(key, row);
    if (JAPANESE.test(title + author) && !JAPANESE.test(it.title)) continue;
    const t = title ? closeness(title, [it.title, withoutVolume(it.title), it.yomi]) : null;
    const a = author ? closeness(author, [it.author, it.authorYomi]) : null;
    const extra = title ? Math.min(...[it.title, it.yomi].map((n) => Math.abs(loose(String(n ?? "").split(/ [:=;] /)[0]).length - loose(title).length))) : 0;
    rows.push({ it: row, worth: worth(it), main: t ?? a ?? 0, sub: t === null ? 0 : a ?? 0, extra });
  }
  rows.sort((x, y) => y.main - x.main || y.sub - x.sub || y.worth - x.worth || x.extra - y.extra || (title ? x.it.title.length - y.it.title.length : 0) || (y.it.count ?? 0) - (x.it.count ?? 0) || y.it.year.localeCompare(x.it.year));
  const near = (title ? dropFar : (r) => r)(rows.filter((r) => r.main >= NEAR));
  const best = near[0]?.main ?? 0;
  // 英語で探して日本語の題名が見つかったときは近さを測れないので、見つかったもので足りるとする
  const latin = /^[\x20-\x7e]+$/.test(title || author);
  return {
    best,
    items: near.map((r) => r.it),
    rest: rows.map((r) => r.it),
    found: best >= 2,
    // 著者も入れたときは、著者も合う本が見つかるまで探す
    enough: near.some((r) => r.main === 4 && (!title || !author || r.sub >= 2)) || near.length >= PLENTY || (latin && rows.length > 0),
  };
}
