// 同梱の本データを読み、探す。形式は tools/build_db.py を参照

import { GENRES, PART, distance, formOf, sound, titleParts, withoutVolume } from "./core.js";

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
  const [, name = "", volume = ""] = title.normalize("NFKC").trim().match(/^(.*?)\s*([上中下]|\d{1,3})巻?$/) ?? [];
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
  rows.sort((x, y) => y.main - x.main || y.sub - x.sub || x.extra - y.extra || y.w.count - x.w.count);
  return { items: rows.slice(0, limit).map((r) => {
    const item = toItem(lib, r.w);
    return r.volume ? { ...item, title: `${item.title} ${r.volume}` } : item;
  }), best: rows[0]?.main ?? 0 };
}

// 登録した本に当たるものを返す。著者がないときは、同じ題名が1つだけの場合に限る
export function linkBook(lib, { title, author }) {
  const t = sound(withoutVolume(title));
  const a = sound(author);
  if (!t) return null;
  const same = lib.works.filter((w) => w.keys[0] === t);
  const byAuthor = (w) => w.author.keys.includes(a);
  const parts = a ? titleParts(title).map(sound) : [];
  const hit = a ? same.find(byAuthor) ?? lib.works.find((w) => parts.includes(w.keys[0]) && byAuthor(w)) : same.length === 1 && [...t].length > 2 ? same[0] : null;
  return hit ? toItem(lib, hit) : null;
}

// 本データにない本でも、著者の読みだけは返す
export function linkAuthor(lib, author) {
  const name = sound(author);
  const yomi = name && lib.authors.find((x) => x.keys[0] === name && x.yomi)?.yomi;
  return yomi ? { authorYomi: yomi } : null;
}

// 本データにない本のジャンルを、分類番号と著者から付ける
const SERIES = [["ミステリー", /ミステリ|推理|Mystery/i], ["SF", /SF/], ["ホラー", /ホラー/], ["時代・歴史", /時代|歴史/], ["ファンタジー", /ファンタジ|FT/], ["恋愛", /ロマンス|ハーレクイン/]];

export function guessGenres(lib, { title, author, ndc = "", series = "" }) {
  const hit = linkBook(lib, { title, author });
  if (hit) return hit.genres;
  const form = formOf(ndc);
  const story = !form || form.endsWith("小説");
  const known = [...((story && author && lib.authors.find((x) => x.keys.includes(sound(author)))?.genres) || [])];
  if (story) known.push(...SERIES.filter(([, words]) => words.test(series)).map(([g]) => g));
  return GENRES.filter((g) => g === form || (g === "料理" && form === "お菓子・パン") || known.includes(g));
}
