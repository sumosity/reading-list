import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { GENRES, addSearch, arrange, choices, formOf, makeBook, pickAuthor, sameBooks, selectBooks } from "../docs/core.js";
import { findAuthors, guessGenres, linkBook, linkReading, parseLibrary, searchLibrary, settle } from "../docs/library.js";

const lib = parseLibrary(readFileSync(new URL("books.txt", import.meta.url), "utf8"));
const find = (want) => searchLibrary(lib, want).items.map((x) => `${x.title}/${x.author}`);

test("本データを読む", () => {
  assert.equal(lib.works.length, 6);
  const [it] = searchLibrary(lib, { title: "本所深川ふしぎ草紙" }).items;
  assert.deepEqual([it.author, it.authorYomi, it.genres], ["宮部みゆき", "ミヤベミユキ", ["ミステリー", "時代・歴史", "日本の小説"]]);
});

test("題名は、読みでも誤字でも見つかる", () => {
  assert.deepEqual(find({ title: "びゃくやこう" }), ["白夜行/東野圭吾"]);
  assert.deepEqual(find({ title: "白夜光" }), ["白夜行/東野圭吾"]);
  assert.ok(searchLibrary(lib, { title: "白夜光" }).best < 1);
  assert.deepEqual(find({ title: "告白", author: "みなとかなえ" }), ["告白/湊かなえ", "告白/別の人"]);
  assert.deepEqual(find({ title: "まったく違う題名" }), []);
});

test("巻の付いた題名は、巻を付けたまま見つける", () => {
  assert.deepEqual(find({ title: "白夜行 上" }), ["白夜行 上/東野圭吾"]);
  assert.deepEqual(find({ title: "ひみつ2" }), ["秘密 2/東野圭吾"]);
});

test("副題まで入れても、題名だけで登録された本を見つける", () => {
  assert.deepEqual(find({ title: "白夜行 雪のなかの二人" }), ["白夜行/東野圭吾"]);
  assert.deepEqual(linkBook(lib, { title: "白夜行 雪のなかの二人", author: "東野圭吾" }).genres, ["ミステリー", "日本の小説"]);
  assert.equal(linkBook(lib, { title: "白夜行 雪のなかの二人", author: "" }), null);
  const near = arrange([{ title: "キッチン観覧車 [2]", author: "", yomi: "", authorYomi: "", year: "" }, { title: "キッチン観覧車", author: "", yomi: "", authorYomi: "", year: "" }], { title: "キッチン観覧車 日曜日のサンドイッチ" });
  assert.equal(near.items[0].title, "キッチン観覧車");
});

test("著者とジャンルで探す。版の多い本を先にする", () => {
  assert.deepEqual(find({ author: "東野圭悟" }), ["秘密/東野圭吾", "白夜行/東野圭吾"]);
  assert.deepEqual(find({ author: "クリスティ" }), ["そして誰もいなくなった/アガサ・クリスティー"]);
  assert.deepEqual(find({ genre: "時代・歴史" }), ["本所深川ふしぎ草紙/宮部みゆき"]);
  assert.deepEqual(find({ genre: "海外の小説", title: "告白" }), []);
  assert.equal(find({ genre: "ミステリー" }).length, 5);
});

test("登録した本を本データと結び付ける", () => {
  assert.equal(linkBook(lib, { title: "白夜行", author: "" }), null);
  assert.equal(linkBook(lib, { title: "告白", author: "湊 かなえ" }).author, "湊かなえ");
  assert.equal(linkBook(lib, { title: "白夜行", author: "知らない人" }), null);
});

test("本データにない本は、分類番号と著者からジャンルを付ける", () => {
  assert.deepEqual(guessGenres(lib, { title: "新しい本", author: "東野圭吾", ndc: "913.6" }), ["ミステリー", "日本の小説"]);
  assert.deepEqual(guessGenres(lib, { title: "新しい本", author: "東野圭吾", ndc: "914.6" }), ["エッセイ"]);
  assert.deepEqual(guessGenres(lib, { title: "料理の本", author: "知らない人", ndc: "596" }), ["料理"]);
  assert.deepEqual(guessGenres(lib, { title: "パンの本", author: "", ndc: "596.63" }), ["料理", "お菓子・パン"]);
  assert.deepEqual(["913.6", "933.7", "929.13", "949.83", "911.1", "910.26", "210", "383.8"].map(formOf), ["日本の小説", "海外の小説", "海外の小説", "海外の小説", "詩歌", "", "", "料理"]);
});

test("英字の著者名を、本に書かれた日本語の名前に替える", () => {
  assert.equal(pickAuthor("Weir, Andy, 1972-", "アンディ・ウィアー 著,小野田和子 訳"), "アンディ・ウィアー");
  assert.equal(pickAuthor("Christie, Agatha, 1890-1976", "アガサ・クリスティー, ジョン・カラン 著,山本やよい 訳"), "アガサ・クリスティー");
  assert.equal(pickAuthor("", "東宝ステラ 編集"), "東宝ステラ");
  assert.equal(pickAuthor("東野, 圭吾, 1958-", "東野圭吾 [著]"), "東野圭吾");
  assert.equal(pickAuthor("Weir, Andy", ""), "Andy Weir");
  assert.equal(linkBook(lib, { title: "そして誰もいなくなった 上", author: "Agatha Christie" }).author, "アガサ・クリスティー");
  assert.deepEqual(guessGenres(lib, { title: "別の本", author: "Agatha Christie", ndc: "933.7" }), ["ミステリー", "海外の小説"]);
  assert.deepEqual(guessGenres(lib, { title: "別の本", author: "", ndc: "933.7", series: "ハヤカワ文庫 SF ; 2506" }), ["SF", "海外の小説"]);
});

test("上下巻の小説を、同じ題名の冊子より先に出し、版ごとのジャンルを合わせる", () => {
  const x = (title, author, ndc, genres) => ({ title, author, ndc, genres, yomi: "", authorYomi: "", year: "2026" });
  const r = arrange([x("メアリー", "東宝ステラ", "", []), x("メアリー 上", "ウィアー", "933.7", ["海外の小説"]), x("メアリー 上", "ウィアー", "933.7", ["SF", "海外の小説"])], { title: "メアリー" });
  assert.deepEqual(r.items.map((i) => i.title), ["メアリー 上", "メアリー"]);
  assert.deepEqual(r.items[0].genres, ["SF", "海外の小説"]);
});

test("検索の履歴は、書きかけを入れ替え、お気に入りを残す", () => {
  const w = (author) => ({ title: "", author, genre: "" });
  let list = addSearch([], w("東野"));
  list = addSearch(list, w("東野圭吾"), list[0]);
  assert.deepEqual(list.map((s) => s.author), ["東野圭吾"]);
  list[0].star = true;
  for (let i = 0; i < 20; i++) list = addSearch(list, w(`著者${i}`));
  assert.equal(list.length, 16);
  assert.equal(list.at(-1).author, "東野圭吾");
  list = addSearch(list, w("東野 圭吾"));
  assert.deepEqual([list.length, list[0].author, list[0].star], [16, "東野圭吾", true]);
});

test("一覧をジャンルと著者で絞り込む", () => {
  const books = [["白夜行", "東野圭吾", "ヒガシノケイゴ", ["ミステリー", "日本の小説"]], ["告白", "湊かなえ", "ミナトカナエ", ["ミステリー"]], ["土", "", "", null]]
    .map(([title, author, authorYomi, genres], i) => makeBook({ title, author, authorYomi, genres, createdAt: 9 - i }));
  const show = (o) => selectBooks(books, o).hits.map((b) => b.title);
  assert.deepEqual(show({ genre: "ミステリー" }), ["白夜行", "告白"]);
  assert.deepEqual(show({ genre: "ミステリー", author: "湊かなえ" }), ["告白"]);
  assert.deepEqual(show({ query: "みすてりー ひがしの" }), ["白夜行"]);
  assert.deepEqual(choices(books), { genres: ["ミステリー", "日本の小説"], authors: [{ name: "は行", items: ["東野圭吾"] }, { name: "ま行", items: ["湊かなえ"] }] });
});

test("ジャンルのない前の形の記録も読める", () => {
  assert.equal(makeBook({ title: "本" }).genres, null);
  assert.deepEqual(makeBook({ title: "本", genres: ["SF", "知らない言葉", "恋愛"] }).genres, ["恋愛", "SF"]);
});

test("配信する本データは、アプリと同じジャンルを使う", () => {
  const text = readFileSync(new URL("../docs/data/books.txt", import.meta.url), "utf8");
  assert.equal(text.slice(0, text.indexOf("\n")), GENRES.join(","));
});

test("書き方がばらばらの行を、題名と著者に分ける", () => {
  const read = (title, author, own, fill) => { const r = settle(lib, { title, author }, own, fill); return `${r.title}/${r.author}`; };
  for (const line of ["告白 湊かなえ", "湊かなえ　告白", "告白（湊かなえ）", "湊かなえ『告白』", "「告白」湊かなえ著", "告白,湊かなえ", "告白 - 湊かなえ", "告白／みなとかなえ", "湊かなえ：告白"]) assert.equal(read(line), "告白/湊かなえ", line);
  assert.equal(read("湊かなえ", "告白"), "告白/湊かなえ");
  assert.equal(read("白夜行"), "白夜行/東野圭吾");
  assert.equal(read("白夜行", "", [], false), "白夜行/");
  assert.equal(read("びゃくやこう"), "白夜行/東野圭吾");
  assert.equal(read("白夜行 上"), "白夜行 上/東野圭吾");
  assert.equal(read("白夜行 雪のなかの二人"), "白夜行 雪のなかの二人/東野圭吾");
  assert.equal(read("本データにない本／宮部みゆき"), "本データにない本/宮部みゆき");
  assert.equal(read("知らない本 知らない人"), "知らない本 知らない人/");
  assert.equal(read("知らない本（新しい人）", "", ["新しい人"]), "知らない本/新しい人");
  assert.equal(read("知らない本", "アガサクリスティ"), "知らない本/アガサ・クリスティー");
  assert.equal(read("知らない本", "Agatha Christie"), "知らない本/アガサ・クリスティー");
});

test("国立国会図書館サーチの結果から、同じ題名の本を著者ごとに選ぶ", () => {
  const it = (title, author, ndc = "") => ({ title, author, ndc });
  const pick = (items, title) => sameBooks(items, title).map((x) => x.author);
  assert.deepEqual(pick([it("母性", "研究者", "367"), it("母性", "研究者", "367"), it("母性", "作家", "913.6"), it("母性愛", "別人"), it("母性", "")], "母性"), ["作家", "研究者"]);
  assert.deepEqual(pick([it("本 : 副題", "甲"), it("本 2", "乙")], "本 上"), ["甲", "乙"]);
  assert.deepEqual(pick([], "本"), []);
});

test("知らない著者の行には、分け方の候補を出す", () => {
  const cuts = (line) => settle(lib, { title: line }).cuts.map((c) => `${c.title}/${c.author}`);
  assert.ok(cuts("知らない本の話 山田花子").includes("知らない本の話/山田花子"));
  assert.ok(cuts("山田花子 知らない本の話").includes("知らない本の話/山田花子"));
  assert.deepEqual(cuts("韓国語 初級1"), ["初級1/韓国語"]);
  // 題名の中の人名かもしれないので、決めずに候補にする
  assert.deepEqual(cuts("評伝 宮部みゆき"), ["評伝/宮部みゆき"]);
  assert.equal(settle(lib, { title: "評伝 宮部みゆき" }).author, "");
  // 姓名のそろった著者と3字以上の題名は、空白だけの区切りでも決める
  assert.equal(settle(lib, { title: "本データにない本 宮部みゆき" }).author, "宮部みゆき");
  assert.deepEqual(cuts("知らない本"), []);
});

test("似ているだけの本から、著者を自動で入れない", () => {
  const small = parseLibrary(`${GENRES.join(",")}\n#甲\t\t0\nヘル\t\t10000\t9\n閨鬼\tケイキ\t10000\t9\n2\t\t10000\t9\n空の\t\t10000\t9\n秘密\tヒミツ\t10000\t9\nレイン\t\t10000\t9\n#乙\t\t0\nレーン\t\t10000\t1\n告白\t\t10000\t1\n#丙\t\t0\n告白\t\t10000\t5\n`);
  const author = (title) => settle(small, { title }).author;
  for (const title of ["プロジェクト ヘイル メアリー", "ケーキ", "秘密 2024", "空の上"]) assert.equal(author(title), "", title);
  assert.equal(author("レーン"), "乙");
  assert.equal(author("ひみつ"), "");
  assert.equal(author("秘密 上"), "甲");
  for (const title of ["2001", "空の上"]) assert.ok(!searchLibrary(small, { title }).items.some((it) => / /.test(it.title)), title);
  assert.equal(searchLibrary(small, { title: "秘密2" }).items[0].title, "秘密 2");
  // 自動で入れた著者のときは、同じ題名のほかの著者も候補に残す
  assert.deepEqual(settle(small, { title: "告白", author: "丙", auto: true }).maybe, ["乙"]);
  assert.deepEqual(settle(small, { title: "告白", author: "丙" }).maybe, []);
});

test("著者の表記揺れをそろえ、決められないときは候補を出す", () => {
  const auto = settle(lib, { title: "告白", author: "" });
  assert.deepEqual([auto.author, auto.maybe, auto.genres], ["湊かなえ", ["別の人"], ["ミステリー", "日本の小説"]]);
  assert.equal(settle(lib, { title: "告白", author: "" }, ["別の人"]).author, "別の人");
  assert.deepEqual(settle(lib, { title: "告白", author: "" }, [], false), { title: "告白", author: "", maybe: ["湊かなえ", "別の人"], cuts: [] });
  assert.deepEqual(settle(lib, { title: "知らない本", author: "東野圭悟" }), { title: "知らない本", author: "東野圭悟", maybe: ["東野圭吾"] });
  assert.equal(settle(lib, { title: "白夜行", author: "東野 圭吾" }, ["東野圭吾"]).author, "東野圭吾");
  assert.deepEqual(findAuthors(lib, "ひがし"), ["東野圭吾"]);
  assert.deepEqual(findAuthors(lib, "宮部", ["宮部みゆき", "宮部太郎"]).sort(), ["宮部みゆき", "宮部太郎"].sort());
  assert.deepEqual(findAuthors(lib, ""), []);
});

test("本データにない本は、題名の初めの部分から読みを取る", () => {
  const yomi = (title) => linkReading(lib, { title, author: "" })?.headYomi;
  assert.equal(yomi("白夜行 完全版"), "ビャクヤコウ 完全版");
  assert.equal(linkReading(lib, { title: "白夜行 完全版", author: "白夜行編集部" }).authorYomi, "ビャクヤコウ編集部");
  assert.equal(yomi("白夜行完全版"), undefined);
  assert.equal(yomi("知らない本 完全版"), undefined);
});
