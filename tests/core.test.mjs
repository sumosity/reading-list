import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../docs/core.js";

const book = (o) => c.makeBook({ title: "x", ...o }, 1000);

test("検索はかな・全角半角・空白の違いを無視する", () => {
  const books = [
    book({ title: "ノルウェイの森", author: "村上春樹" }),
    book({ title: "火車", yomi: "カシャ", author: "宮部みゆき", memo: "図書館で見た" }),
    book({ title: "1Q84", author: "村上春樹" }),
  ];
  const titles = (q) => c.selectBooks(books, { query: q }).map((b) => b.title);
  assert.deepEqual(titles("のるうぇい"), ["ノルウェイの森"]);
  assert.deepEqual(titles("かしゃ"), ["火車"]);
  assert.deepEqual(titles("1q84"), ["1Q84"]);
  assert.deepEqual(titles("村上 春樹").length, 2);
  assert.deepEqual(titles("村上　森"), ["ノルウェイの森"]);
  assert.deepEqual(titles("図書館"), ["火車"]);
  assert.deepEqual(titles("・").length, 3);
  assert.deepEqual(titles("ない本"), []);
});

test("買った・読んだで絞り込む", () => {
  const books = [
    book({ title: "a" }),
    book({ title: "b", bought: true }),
    book({ title: "c", bought: true, read: true }),
  ];
  const titles = (f) => c.selectBooks(books, { sort: "title", ...f }).map((b) => b.title).join("");
  assert.equal(titles({ bought: "no" }), "a");
  assert.equal(titles({ bought: "yes", read: "no" }), "b");
  assert.equal(titles({ read: "yes" }), "c");
  assert.equal(titles({}), "abc");
});

test("並べ替え", () => {
  const books = [
    book({ title: "い", author: "", createdAt: 1 }),
    book({ title: "あ", author: "う", createdAt: 3 }),
    book({ title: "う", author: "あ", createdAt: 2 }),
  ];
  const order = (sort) => c.selectBooks(books, { sort }).map((b) => b.title).join("");
  assert.equal(order("new"), "あうい");
  assert.equal(order("title"), "あいう");
  assert.equal(order("author"), "うあい");
});

test("メモ帳の行を題名として読む", () => {
  const t = (s) => c.parseLines(s);
  assert.deepEqual(
    t("・火車\n\n　□ 告白　\n1. 三体\n２）白夜行\n③ 模倣犯\n[x] 罪と罰\n✔️ こころ").map((b) => b.title),
    ["火車", "告白", "三体", "白夜行", "模倣犯", "罪と罰", "こころ"],
  );
  assert.deepEqual(
    t("100万回生きたねこ\n1Q84\n3.11の記録\n1984年\n11/22/63\n砂の器（上）\n24人のビリー・ミリガン").map((b) => b.title),
    ["100万回生きたねこ", "1Q84", "3.11の記録", "1984年", "11/22/63", "砂の器（上）", "24人のビリー・ミリガン"],
  );
  assert.deepEqual(t("火車 / 宮部みゆき / 借金の話 / 長め"), [{ title: "火車", author: "宮部みゆき", memo: "借金の話 / 長め" }]);
  assert.deepEqual(t("火車 ／ 宮部みゆき")[0].author, "宮部みゆき");
  assert.deepEqual(t("『火車』宮部みゆき"), [{ title: "火車", author: "宮部みゆき", memo: "" }]);
  assert.deepEqual(t(" \n・\n"), []);
});

test("同じ本を見つける", () => {
  const books = [book({ title: "火車", author: "宮部 みゆき" })];
  assert.ok(c.findSame(books, { title: "火車", author: "" }));
  assert.ok(c.findSame(books, { title: "「火車」", author: "宮部みゆき" }));
  assert.equal(c.findSame(books, { title: "火車", author: "別の人" }), undefined);
  assert.equal(c.findSame(books, { title: "", author: "" }), undefined);
});

test("バックアップを書いて読むと元に戻る", () => {
  const books = [book({ title: "火車", memo: "改行\nあり", bought: true })];
  assert.deepEqual(c.parseBackup("\uFEFF" + c.makeBackup(books)), books);
  assert.throws(() => c.parseBackup("火車"), /バックアップ/);
  assert.throws(() => c.parseBackup('{"books":[]}'), /バックアップ/);
  assert.throws(() => c.parseBackup("null"), /バックアップ/);
});

test("読み込みで今の本を消さず、新しい方を残す", () => {
  const now = [book({ id: "a", title: "今", updatedAt: 5 }), book({ id: "b", title: "今だけ" })];
  const old = [book({ id: "a", title: "昔", updatedAt: 1 }), book({ id: "c", title: "追加" })];
  const r = c.mergeBooks(now, old);
  assert.deepEqual(r.books.map((b) => b.title), ["今", "今だけ", "追加"]);
  assert.deepEqual([r.added, r.updated], [1, 0]);
});

test("著者名を読みやすくする", () => {
  assert.equal(c.cleanAuthor("東野, 圭吾, 1958-"), "東野圭吾");
  assert.equal(c.cleanAuthor("宮部／みゆき"), "宮部みゆき");
  assert.equal(c.cleanAuthor("Christie, Agatha, 1890-1976"), "Agatha Christie");
  assert.equal(c.cleanAuthor("ビートたけし, 1947-"), "ビートたけし");
  assert.equal(c.cleanAuthor(""), "");
});

test("検索結果は版違いをまとめ、題名が近い順にする", () => {
  const it = (title, year, yomi = "") => ({ title, year, yomi, author: "村上春樹" });
  const r = c.arrangeResults(
    [it("森の話", "2020"), it("ノルウェイの森 上", "2004"), it("ノルウェイの森", "1987"), it("ノルウェイの森", "2010")],
    "ノルウェイの森",
  );
  assert.deepEqual(r.map((x) => `${x.title}${x.year}`), ["ノルウェイの森2010", "ノルウェイの森 上2004", "森の話2020"]);
});

test("検索のURLは入力した条件だけを含む", () => {
  const p = new URL(c.searchUrl({ title: " 火車&x=1 ", from: "20" })).searchParams;
  assert.equal(p.get("title"), "火車&x=1");
  assert.equal(p.has("x") || p.has("creator") || p.has("any") || p.has("from"), false);
});
