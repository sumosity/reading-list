import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../docs/core.js";

const book = (o) => c.makeBook({ title: "x", ...o }, 1000);

const books = [
  book({ title: "ノルウェイの森", author: "村上春樹" }),
  book({ title: "火車", yomi: "カシャ", author: "宮部みゆき", authorYomi: "ミヤベミユキ", memo: "図書館で見た" }),
  book({ title: "1Q84", author: "村上春樹" }),
  book({ title: "白夜行", author: "東野圭吾" }),
  book({ title: "西遊記", author: "齋藤健" }),
];
const find = (query) => {
  const r = c.selectBooks(books, { query });
  return [r.hits, r.maybe].map((l) => l.map((b) => b.title));
};

test("表記の違いがあっても見つける", () => {
  for (const q of ["のるうぇい", "ノルウエイ", "ﾉﾙｳｪｲ", "ノルウェーの森"]) assert.deepEqual(find(q)[0], ["ノルウェイの森"], q);
  for (const q of ["かしゃ", "カシヤ", "みやべ", "図書館"]) assert.deepEqual(find(q)[0], ["火車"], q);
  assert.deepEqual(find("1q84")[0], ["1Q84"]);
  assert.deepEqual(find("村上　森")[0], ["ノルウェイの森"]);
  assert.deepEqual(find("斎藤")[0], ["西遊記"]);
  assert.equal(c.selectBooks([book({ title: "夜のうみ" })], { query: "うみ" }).hits.length, 1);
  assert.equal(find("・")[0].length, books.length);
});

test("少しの誤字は「もしかして」に出す", () => {
  assert.deepEqual(find("白夜光"), [[], ["白夜行"]]);
  assert.deepEqual(find("東野圭悟"), [[], ["白夜行"]]);
  assert.deepEqual(find("みやべみゆい"), [[], ["火車"]]);
  assert.deepEqual(find("ない本"), [[], []]);
  assert.deepEqual(find("火星"), [[], []]);
});

test("違いの数", () => {
  assert.equal(c.distance("abc", "xxabcxx"), 0);
  assert.equal(c.distance("abc", "xxabxx"), 1);
  assert.equal(c.distance("abcd", "abxcd"), 1);
  assert.equal(c.distance("abc", ""), 3);
});

test("絞り込みと並べ替え", () => {
  const list = [
    book({ title: "い", author: "", createdAt: 1 }),
    book({ title: "あ", author: "う", createdAt: 3, bought: true }),
    book({ title: "う", author: "あ", createdAt: 2, bought: true, read: true }),
  ];
  const t = (o) => c.selectBooks(list, o).hits.map((b) => b.title).join("");
  assert.equal(t({ state: "wanted" }), "い");
  assert.equal(t({ state: "unread" }), "あい");
  assert.equal(t({ state: "waiting" }), "あ");
  assert.equal(t({ state: "read" }), "う");
  assert.equal(t({ sort: "title" }), "あいう");
  assert.equal(t({ sort: "author" }), "うあい");
});

test("タイトル順は五十音の行、著者順は著者で分ける", () => {
  assert.deepEqual(["アキ", "がっこう", "ヴェニス", "っ", "ぱん", "ゃ", "をとこ", "「ねこ」", "1Q84", "漢字", ""].map(c.rowOf),
    ["あ行", "か行", "あ行", "た行", "は行", "や行", "わ行", "な行", "その他", "その他", "その他"]);
  const list = [
    book({ title: "漢字の本", author: "K Village" }), book({ title: "火車", yomi: "カシャ", author: "宮部みゆき" }), book({ title: "「あ」", author: "" }),
    book({ title: "ガラス", author: "宮部みゆき", authorYomi: "ミヤベミユキ" }), book({ title: "いす", author: "阿部", authorYomi: "アベ" }),
  ];
  const show = (o) => c.selectBooks(list, o).groups.map((g) => [g.name, ...g.items.map((b) => b.title)].join(" "));
  assert.deepEqual(show({ sort: "title" }), ["あ行 「あ」 いす", "か行 火車 ガラス", "その他 漢字の本"]);
  assert.deepEqual(show({ sort: "author" }), ["阿部 いす", "宮部みゆき 火車 ガラス", "K Village 漢字の本", "著者なし 「あ」"]);
  assert.deepEqual(show({ sort: "new" }).length, 1);
  assert.deepEqual(show({ sort: "title", query: "宮部" }), ["か行 火車 ガラス"]);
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

test("著者名を読みやすくする", () => {
  assert.equal(c.cleanAuthor("東野, 圭吾, 1958-"), "東野圭吾");
  assert.equal(c.cleanAuthor("宮部／みゆき"), "宮部みゆき");
  assert.equal(c.cleanAuthor("Christie, Agatha, 1890-1976"), "Agatha Christie");
  assert.equal(c.cleanAuthor("ビートたけし, 1947-"), "ビートたけし");
  assert.equal(c.cleanAuthor(""), "");
});

const it = (title, author = "", yomi = "", year = "2000") => ({ title, author, yomi, authorYomi: "", year });
const titles = (r) => r.items.map((x) => x.title);

test("候補は近い順に並べ、関係の薄い本を除く", () => {
  const r = c.arrange(
    [it("映画の話"), it("ノルウェイの森を読む"), it("新・ノルウェイの森"), it("ノルウェイの森"), it("ノルウェイの森"), it("Norwegian wood")],
    { title: "ノルウエイの森" },
  );
  assert.deepEqual(titles(r), ["ノルウェイの森", "ノルウェイの森を読む", "新・ノルウェイの森"]);
  assert.ok(r.found && r.enough);
});

test("同じくらい近ければ、短い題名を先にする", () => {
  const r = c.arrange([it("告白 1", "湊かなえ", "コクハク"), it("告白", "湊かなえ", "コクハク")], { title: "こくはく" });
  assert.deepEqual(titles(r), ["告白", "告白 1"]);
});

test("誤字のある題名でも候補に出す", () => {
  const near = (title, want) => c.arrange([it("別の本"), it(title)], { title: want });
  for (const [title, want] of [["白夜行", "白夜光"], ["世界の中心で、愛をさけぶ", "世界の中心で愛を叫ぶ"], ["容疑者Xの献身", "容疑者エックスの献身"]]) {
    const r = near(title, want);
    assert.deepEqual(titles(r), [title], want);
    assert.ok(!r.found && !r.enough);
  }
});

test("著者だけでも、英語でも探せる", () => {
  assert.deepEqual(titles(c.arrange([it("A本", "東野圭吾"), it("B本", "別の人")], { author: "東野圭悟" })), ["A本"]);
  const r = c.arrange([it("ハリー・ポッターと賢者の石")], { title: "Harry Potter" });
  assert.deepEqual([r.items.length, r.rest.length, r.enough], [0, 1, true]);
});

test("尋ねる条件は多くても4つ", () => {
  assert.deepEqual(c.searchPlans({ title: "白夜光", author: "" }).map((p) => p.title), ["白夜光", "白夜", "夜光"]);
  assert.deepEqual(c.searchPlans({ title: "", author: "東野圭悟" }).map((p) => p.author), ["東野圭悟", "東野", "圭悟"]);
  assert.deepEqual(c.searchPlans({ title: "ノルウェーの森", author: "" }).map((p) => p.title), ["ノルウェーの森", "ノルウェイの森", "ノルウェ", "ェーの森"]);
  assert.deepEqual(c.searchPlans({ title: "白夜光", author: "東野" }).map((p) => [p.title, p.author]), [["白夜光", "東野"], ["白夜光", undefined], ["白夜", "東野"], ["夜光", "東野"]]);
  assert.deepEqual(c.searchPlans({ title: "オムニセクシャル", author: "" }).map((p) => p.title), ["オムニセクシャル", "オムニセクシュアル", "オムニセ", "クシャル"]);
  assert.equal(c.searchPlans({ title: "カジュアルなヘイル", author: "" }).length, 4);
  for (const [a, b] of [["セクシャル", "セクシュアル"], ["ヴァイオリン", "バイオリン"], ["ダイヤ", "ダイア"], ["オリーヴ", "オリーブ"]]) assert.equal(c.sound(a), c.sound(b), a);
  assert.equal(c.sameBooks([{ title: "オムニセクシュアル : 傑作選", author: "甲", ndc: "" }], "オムニセクシャル").length, 1);
  assert.deepEqual(c.searchPlans({ title: "", author: "" }), []);
  const year = String(new Date().getFullYear());
  const it = (title, yomi, ndc, y = "2010") => ({ title, yomi, ndc, year: y, author: "甲" });
  const found = c.arrange([it("鬼の面", "オニノメン", "913.6"), it("オムニチャネル戦略", "", "673"), it("オムニセクシュアル : 傑作選", "", "", year)], { title: "オムニ" });
  assert.deepEqual(found.items.map((b) => b.title), ["オムニセクシュアル : 傑作選", "オムニチャネル戦略"]);
  assert.equal(c.arrange([it("告白", "", "913.6")], { title: "告白" }).enough, true);
  assert.equal(c.arrange([it("告白", "", "913.6")], { title: "告白", author: "別の人" }).enough, false);
  assert.equal(c.arrange([it("鬼の面", "オニノメン", "913.6")], { title: "オムニ" }).items.length, 1);
  const p = new URL(c.searchUrl({ title: "火車&x=1" })).searchParams;
  assert.equal(p.get("title"), "火車&x=1");
  assert.equal(p.has("x") || p.has("creator"), false);
});

test("バックアップから元に戻せる", () => {
  const all = [book({ title: "火車", author: "宮部みゆき", genres: ["ミステリー"], memo: "改行\nと\"引用\"と}", bought: true, looked: true, tagged: true }), book({ title: "未調査" }), book({ title: "なし", genres: [], read: true })];
  const searches = c.readSearches([{ title: "", author: "宮部みゆき", genre: "", star: true, found: [{ title: "x" }], foundAt: 5 }]);
  const text = c.packBackup({ books: all, searches, color: "blue" });
  const plain = (list) => list.map(({ id, ...b }) => b);
  for (const t of [text, `前の文\n\`\`\`json\n${text}\n\`\`\`\n後の文`]) {
    const back = c.readBackup(t);
    assert.deepEqual(plain(back.books), plain(all));
    assert.deepEqual([back.color, back.searches.length, back.searches[0].star, back.searches[0].found], ["blue", 1, true, []]);
    assert.equal(new Set(back.books.map((b) => b.id)).size, 3);
  }
  const only = c.packBackup({ books: all });
  assert.ok(!/searches|color/.test(only));
  assert.deepEqual([c.readBackup(only).books.length, c.readBackup(only).searches, c.readBackup(only).color], [3, null, undefined]);
  for (const bad of ["", "文章", "{}", '{"books":[]}', '{"books":[{"title":""}]}', text.slice(0, -40)]) assert.equal(c.readBackup(bad), null, bad);
});

test("読みの分からない漢字の著者だけを、尋ねる相手にする", () => {
  const ask = (...list) => c.findUnasked(list.map(book))?.author;
  assert.equal(ask({ author: "漢字太郎" }), "漢字太郎");
  assert.equal(ask({ author: "漢字太郎", asked: true }), undefined);
  assert.equal(ask({ author: "漢字太郎" }, { author: "漢字 太郎", authorYomi: "カンジタロウ" }), undefined);
  assert.equal(ask({ author: "あさの漢" }, { author: "Weir" }, { author: "" }), undefined);
});
