// 同梱の本データを読み、探す。形式は tools/build_db.py を参照

import { dropFar, GENRES, PART, distance, formOf, loose, normalize, sound, titleParts, withoutVolume } from "./core.js";

const NEAR = 0.6;

function names(names, hex) {
  const bits = parseInt(hex, 16) || 0;
  return names.filter((_, i) => bits & (1 << i));
}

export function parseLibrary(text) {
  const lines = text.split("\n");
  const order = lines[0].split(",").map((g) => (GENRES.includes(g) ? g : ""));
  const authors = [];
  const works = [];
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const [a, b, c, d] = line.split("\t");
    if (a.startsWith("#") && !/^\d+$/.test(d)) {
      const name = a.slice(1);
      authors.push({ name, yomi: b, genres: names(order, c), keys: [sound(name), sound(b), sound(d)], works: [] });
    } else if (authors.length) {
      const author = authors.at(-1);
      const work = { title: a, yomi: b, bits: c, count: Number(d) || 1, author, keys: [sound(a), sound(b)] };
      author.works.push(work);
      works.push(work);
    }
  }
  return { order, authors, works };
}

function toItem(lib, w) {
  return { title: w.title, author: w.author.name, yomi: w.yomi, authorYomi: w.author.yomi, genres: names(lib.order, w.bits).filter(Boolean), year: "", count: w.count };
}

// 4:同じ 3:先頭が同じ 2:含む 1未満:近さ
function score(word, letters, keys) {
  let best = 0;
  for (const key of keys) {
    if (!key) continue;
    if (key === word) return 4;
    if (key.startsWith(word)) best = Math.max(best, 3);
    else if (key.includes(word)) best = Math.max(best, 2);
    else if (best < 1 && letters.length > 1) {
      let same = 0;
      for (const c of letters) if (key.includes(c)) same++;
      if (same < letters.length * NEAR) continue;
      const gap = Math.max(0, letters.length - key.length);
      best = Math.max(best, 1 - Math.max(distance(word, key), gap) / letters.length);
    }
  }
  return best;
}

export function searchLibrary(lib, { title = "", author = "", genre = "" }, limit = 100) {
  const t = sound(title);
  const a = sound(author);
  // 本データは巻を分けていないので、「題名 2」は「題名」に当て、巻を付けて返す
  // 「空の上」や「2001」を巻と取り違えないよう、間を空けた字か、「巻」の付いた字か、かな・漢字に続く2桁までの数字に限る
  const [, name = "", ...marks] = title.normalize("NFKC").trim().match(/^(.*?)(?:\s+([上中下]|\d{1,3})巻?|([上中下]|\d{1,3})巻|(?<=[ぁ-んァ-ヶー一-龠])(\d{1,2}))$/) ?? [];
  const volume = marks.find(Boolean) ?? "";
  const base = sound(name);
  const parts = titleParts(title).map(sound);
  const bit = genre ? 1 << lib.order.indexOf(genre) : 0;
  const fits = (w) => !genre || parseInt(w.bits, 16) & bit;
  const nearness = new Map();
  if (a) {
    const letters = [...a];
    for (const x of lib.authors) nearness.set(x, score(a, letters, x.keys));
  }
  let rows = [];
  if (t) {
    const letters = [...t];
    for (const w of lib.works) {
      if (!fits(w)) continue;
      const isVolume = base && w.keys.includes(base);
      let main = isVolume ? 4 : score(t, letters, w.keys);
      if (main < PART && parts.some((p) => w.keys.includes(p))) main = PART;
      if (main >= NEAR) rows.push({ w, main, volume: isVolume && !w.keys.includes(t) ? volume : "", sub: nearness.get(w.author) ?? 0, extra: Math.abs(w.keys[0].length - letters.length) });
    }
  } else {
    const best = Math.max(0, ...lib.authors.map((x) => nearness.get(x) ?? 0));
    for (const w of lib.works) {
      const main = a ? nearness.get(w.author) : 1;
      // 著者の名前が見つかったときは、似た名前の人を混ぜない
      if (fits(w) && main >= (best >= 2 ? 2 : NEAR)) rows.push({ w, main, sub: 0, extra: 0 });
    }
  }
  if (t) rows = dropFar(rows);
  rows.sort((x, y) => y.main - x.main || y.sub - x.sub || x.extra - y.extra || y.w.count - x.w.count);
  return { items: rows.slice(0, limit).map((r) => {
    const item = toItem(lib, r.w);
    return r.volume ? { ...item, title: `${item.title} ${r.volume}` } : item;
  }), best: rows[0]?.main ?? 0 };
}

// 登録した本に当たるものを返す。本データにない同じ題名の本もあるので、著者がないときは決めない
export function linkBook(lib, { title, author }) {
  const t = sound(withoutVolume(title));
  const a = sound(author);
  if (!t || !a) return null;
  const same = lib.works.filter((w) => w.keys[0] === t);
  const byAuthor = (w) => w.author.keys.includes(a);
  const parts = titleParts(title).map(sound);
  const hit = same.find(byAuthor) ?? lib.works.find((w) => parts.includes(w.keys[0]) && byAuthor(w));
  return hit ? toItem(lib, hit) : null;
}

// ---- まとめて登録の1行を読み解く ----

const nearest = (word, keys) => score(word, [...word], keys);

// 名前に近い著者。own は登録した本の著者で、同じ近さなら先に出す
export function findAuthors(lib, name, own = [], limit = 4) {
  const word = sound(name);
  if (!word) return [];
  const found = new Map();
  for (const n of own) found.set(sound(n), { name: n, near: nearest(word, [sound(n)]), size: Infinity });
  for (const x of lib.authors) {
    const near = nearest(word, x.keys);
    const old = found.get(x.keys[0]);
    if (old) old.near = Math.max(old.near, near);
    else if (near >= NEAR) found.set(x.keys[0], { name: x.name, near, size: x.works.length });
  }
  return [...found.values()].filter((x) => x.near >= NEAR).sort((a, b) => b.near - a.near || b.size - a.size).slice(0, limit).map((x) => x.name);
}

// 同じ人の名前を1つの書き方にそろえる。知らない名前なら null を返す
function sameAuthor(lib, name, own) {
  const word = sound(name);
  if (!word) return null;
  const mine = own.find((n) => sound(n) === word);
  if (mine) return mine;
  const exact = lib.authors.find((x) => x.keys[0] === word);
  if (exact) return exact.name;
  // 読みや英字の名前は、当てはまる人が1人のときだけ使う
  const byKana = lib.authors.filter((x) => x.keys.includes(word));
  return byKana.length === 1 ? own.find((n) => sound(n) === byKana[0].keys[0]) ?? byKana[0].name : null;
}

// 1行を題名と著者に分ける分け方をすべて返す。3つ目は、空白でなく記号で区切られているか
function splits(line) {
  const pairs = [];
  const both = (a, b, isMarked = true) => {
    const [x, y] = [a, b].map((s) => s.trim());
    if (x && y) pairs.push([x, y, isMarked], [y, x, isMarked]);
  };
  const quoted = line.match(/^(.*?)[『「](.+)[』」](.*)$/);
  if (quoted && !(quoted[1].trim() && quoted[3].trim())) both(quoted[2], quoted[1] || quoted[3]);
  const closed = line.match(/^(.+?)[\s\u3000]*[(（【[〔](.+?)[)）】\]〕]$/);
  if (closed) both(closed[1], closed[2]);
  for (const m of line.matchAll(/[\s\u3000]*[/／|｜,，、:：][\s\u3000]*|[\s\u3000]+[-–—―][\s\u3000]+|[\s\u3000]+/g)) both(line.slice(0, m.index), line.slice(m.index + m[0].length), Boolean(m[0].trim()));
  return pairs.map(([title, author, isMarked]) => [title, author.replace(/[\s\u3000]*(?:著|作|さん|先生)$/, ""), isMarked]);
}

// 人の名前らしくない言葉。題名の一部を著者と取り違えないために使う
const PHRASE = /\d|の[\u4e00-\u9fffァ-ヶ]/;

// 題名か読みが同じ本を、書き方の近さ、登録した本の著者、小説、版の多い順に返す。読みは「ケーキ」と「ケイキ」を区別する
// 副題まで入れた題名は、初めの部分が1人の著者の本に決まるときだけ返す
function sameTitle(lib, title, own) {
  const mine = new Set(own.map(sound));
  const worth = (w) => 2 * mine.has(w.author.keys[0]) + names(lib.order, w.bits).some((g) => g.endsWith("小説"));
  const word = sound(withoutVolume(title));
  if (!word) return [];
  const plain = withoutVolume(title);
  const like = (w) => [normalize, loose, sound].findIndex((even) => even(w.title) === even(plain)) + 1 || 4;
  const order = (list) => list.filter((w) => w.author.name).sort((a, b) => like(a) - like(b) || worth(b) - worth(a) || b.count - a.count);
  const near = loose(plain);
  const same = order(lib.works.filter((w) => w.keys[0] === word || w.keys[1] === word && loose(w.yomi) === near));
  // 短い読みは、かなの題名の別の本と重なりやすい。読みだけが同じ本は、長い読みで題名が1つに決まるときだけ返す
  const isKana = same.length && same[0].keys[0] !== word;
  if (same.length && (!isKana || [...near].length >= 5 && new Set(same.map((w) => w.keys[0])).size === 1)) return same;
  const [head] = title.normalize("NFKC").trim().split(/[\s:~〜]+/);
  const first = sound(head);
  const part = titleParts(title).includes(head) ? order(lib.works.filter((w) => w.keys[0] === first)) : [];
  return new Set(part.map((w) => w.author)).size === 1 ? part.slice(0, 1) : [];
}

// 題名と著者の順番や区切り方が違っていても、本データと登録した本の著者から正しく分ける。maybe は著者の候補、cuts は分け方の候補
// 題名だけのときは、いちばん当てはまりそうな本の著者を入れる。fill が false なら入れない
// auto は、著者が自動で入れたものか。そのときは、同じ題名のほかの著者も候補に返す
export function settle(lib, { title, author = "", auto = false }, own = [], fill = true) {
  const pairs = author ? [[title, author], [author, title]] : splits(title);
  const link = (t, a) => linkBook(lib, { title: t, author: a });
  for (const [t, a] of pairs) {
    const hit = link(t, a);
    if (!hit) continue;
    const name = sameAuthor(lib, hit.author, own) ?? hit.author;
    const others = auto ? sameTitle(lib, t, own).map((w) => w.author.name).filter((n) => sound(n) !== sound(name)) : [];
    return { title: t, author: name, genres: hit.genres, maybe: [...new Set(others)].slice(0, 3) };
  }
  if (!author) {
    const [best, ...others] = fill ? sameTitle(lib, title, own) : [];
    if (best) {
      const names = [best, ...others].map((w) => sameAuthor(lib, w.author.name, own) ?? w.author.name);
      // 読みで入れた題名は、本の題名に替える
      const word = sound(withoutVolume(title));
      const whole = best.keys[0] !== word && best.keys[1] === word;
      return { title: whole ? best.title : title, author: names[0], genres: toItem(lib, best).genres, maybe: [...new Set(names)].slice(1, 4) };
    }
  }
  // 空白だけで区切られているときは、題名の中の言葉のこともあるので、姓名のそろった著者と3字以上の題名の組だけを決め、ほかは分け方の候補にとどめる
  const isSure = (t, a) => [...t].length >= 3 && (/・/.test(a) || /[\u4e00-\u9fff]/.test(a) && [...a].length >= 3);
  const known = [];
  for (const [t, a, isMarked] of pairs) {
    const name = (author || !PHRASE.test(a)) && sameAuthor(lib, a, own);
    if (name && (author || isMarked || isSure(t, a))) return { title: t, author: name, maybe: [] };
    if (name) known.push({ title: t, author: name });
  }
  if (author) return { title, author, maybe: findAuthors(lib, author, own, 3) };
  const word = sound(withoutVolume(title));
  const same = lib.works.filter((w) => word && w.keys[0] === word).sort((a, b) => b.count - a.count);
  const cuts = pairs.filter(([, a]) => !PHRASE.test(a) && !/[!?をがへ『「（(]/.test(a) && [...a].length >= 3 && [...a].length <= 12);
  return { title, author, maybe: [...new Set(same.map((w) => w.author.name))].slice(0, 3), cuts: known.length ? known.slice(0, 2) : cuts.slice(-2).map(([t, a]) => ({ title: t, author: a })) };
}

// 本データにない本でも、著者の読みと、空白の前が同じ題名の本の読みは返す。「白夜行 完全版」→「ビャクヤコウ 完全版」
export function linkReading(lib, { title, author }) {
  const name = sound(author);
  const known = (name && lib.authors.find((x) => x.keys[0] === name && x.yomi)?.yomi) || "";
  const [head, ...rest] = title.trim().split(/[\s\u3000]+/);
  const word = rest.length && [...head].length >= 2 ? sound(head) : "";
  const [same] = word ? lib.works.filter((w) => w.keys[0] === word && w.yomi).sort((a, b) => b.count - a.count) : [];
  // 「白夜行編集部」のように、著者の名前も同じ言葉で始まることがある
  const authorYomi = known || (same && author.startsWith(head) ? same.yomi + author.slice(head.length) : "");
  return authorYomi || same ? { authorYomi, headYomi: same ? [same.yomi, ...rest].join(" ") : "" } : null;
}

// 本データにない本のジャンルを、分類番号と著者から付ける
const SERIES = [["ミステリー", /ミステリ|推理|Mystery/i], ["SF", /SF/], ["ホラー", /ホラー/], ["時代・歴史", /時代|歴史/], ["ファンタジー", /ファンタジ|FT/], ["恋愛", /ロマンス|ハーレクイン/]];

export function guessGenres(lib, { title, author, ndc = "", series = "" }) {
  const hit = linkBook(lib, { title, author });
  if (hit) return hit.genres;
  const form = formOf(ndc);
  const story = !form || form.endsWith("小説");
  const known = [...((story && author && (lib.authors.find((x) => x.keys[0] === sound(author)) ?? lib.authors.find((x) => x.keys.includes(sound(author))))?.genres) || [])];
  if (story) known.push(...SERIES.filter(([, words]) => words.test(series)).map(([g]) => g));
  return GENRES.filter((g) => g === form || (g === "料理" && form === "お菓子・パン") || known.includes(g));
}
