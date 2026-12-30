"""harvest.py と wikidata.py の保存先から、アプリの本データ docs/data/books.txt を作る。

使い方: python -I -X utf8 tools/build_db.py <保存先フォルダ>
形式: 1行目はジャンル名。「#著者 読み ジャンル」の行に、その著者の本「題名 読み ジャンル 版の数」が続く。
区切りはタブ。ジャンルは1行目の順のビットを16進数にしたもの。
"""
import collections
import hashlib
import importlib.util
import json
import re
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("genres", HERE / "genres.py")
G = importlib.util.module_from_spec(spec)
spec.loader.exec_module(G)

BIT = {g: 1 << i for i, g in enumerate(G.GENRES)}
FORMS = {"料理", "日本の小説", "海外の小説", "エッセイ", "ノンフィクション", "詩歌"}
ROLE = re.compile(r"\s+\[?(?:原著|原作|編著|著|作|文|ほか|他|編|選|述|写真|絵|画|詩|句|原案)(?:\]|\s|・|$).*$")
JAPANESE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
LIMIT = 200000


def fold(s):
    s = unicodedata.normalize("NFKC", s).lower()
    s = re.sub(r"[ぁ-ゖ]", lambda m: chr(ord(m[0]) + 0x60), s)
    return re.sub(r"[\s・,、。.'\"「」『』()\[\]〈〉《》【】!?:;~〜\-‐–—=＝ー]", "", s)


def digest(name):
    return hashlib.sha256(fold(name).encode()).hexdigest()[:12]


def clean(name):
    # 没年や刊行年だけが付いた名前「山田太郎-2010」からは、年を除く
    parts = [re.sub(r"\s*(?:-|pub\. ?)\d{4}[\d.]*$", "", p.strip()) for p in re.split(r"[,，／]", name)]
    return [p for p in parts if p and not re.search(r"^(?:平安|鎌倉|室町|江戸|奈良|明治)|世紀$", p) and not re.match(r"(?:active |approximately |ca\. ?|pub\. ?)?\d{3,4}\??\s*(?:-|$)", p)]


def person(book):
    """(まとめるための名前, 画面に出す名前, 読みか英字の名前)"""
    if not book["a"]:
        return None
    name, kana = book["a"][0]
    joined = "".join(clean(name))
    if JAPANESE.search(joined):
        return joined, joined, "".join(clean(kana))
    said = ROLE.sub("", book["r"][0]).strip() if book["r"] else ""
    said = re.sub(r"[\[\]]", "", said).split(",")[0].strip()
    if not JAPANESE.search(said):
        return None
    parts = clean(name)
    return joined, said, " ".join(reversed(parts)) if len(parts) == 2 else ""


def genres(text, table):
    return {g for g, rx in table.items() if rx.search(text)}


def bits(names):
    return format(sum(BIT[n] for n in names), "x")


def main():
    src = Path(sys.argv[1])
    wiki = json.loads((src / "wikidata.json").read_text(encoding="utf-8"))
    wiki_author, wiki_work = collections.defaultdict(set), collections.defaultdict(set)
    for part in ("jobs", "author_genres", "awards"):
        for r in wiki[part]:
            wiki_author[fold(r["author"])] |= genres(r["genre"], G.WIKIDATA)
    for part in ("novels", "forms"):
        for r in wiki[part]:
            wiki_work[fold(r["author"]), fold(r["title"])] |= genres(r["genre"], G.WIKIDATA)
    hand = {fold(k): v for k, v in G.BY_AUTHOR.items()}
    works_by_title = {fold(t): set(g) for t, g in G.WORKS.items()}
    adult = set(G.ADULT_AUTHORS.split())

    works, names, seen, skipped = {}, collections.defaultdict(collections.Counter), set(), collections.Counter()
    for line in (src / "books.jsonl").open(encoding="utf-8"):
        try:
            b = json.loads(line)
        except ValueError:
            continue  # 書きかけの行
        if b["id"] in seen:
            continue
        seen.add(b["id"])
        form = G.form(b["n"])
        text = " ".join([b["t"], *b["s"]])
        who = person(b)
        reason = ("分類" if not form else "日本語以外" if b["l"] != "jpn" or not JAPANESE.search(b["t"]) and not re.search(r"\w", b["t"])
                  else "漫画" if "漫画" in b["g"] else "大人向け" if G.ADULT.search(text + b["p"]) or who and digest(who[1]) in adult else "著者なし" if not who and form != "料理" else "")
        if reason:
            skipped[reason] += 1
            continue
        key, shown, kana = who or ("", "", "")
        names[key][shown, kana] += 1
        title = re.sub(r"\s*(?:マルチメディア)?DAISY図書.*$", "", re.split(r" [:=;] ", b["t"])[0]).strip()
        if not title:
            continue
        yomi = re.sub(r"(?:マルチメディア)?DAISYトショ.*$", "", re.sub(r"\s", "", re.split(r" [:=;] ", b["k"])[0]))
        w = works.setdefault((key, fold(title)), {"t": collections.Counter(), "k": yomi, "n": 0, "child": 0, "vanity": 0, "pocket": False, "own": set(), "form": collections.Counter()})
        w["t"][title] += 1
        w["n"] += 1
        w["child"] += b["c"] == "児童" or "児童図書" in b["g"]
        w["pocket"] |= any(G.POCKET.search(s) for s in b["s"])
        w["vanity"] += bool(G.VANITY.search(b["p"]))
        w["form"][form] += 1
        w["own"] |= genres(text, G.WORDS)
        if form == "料理" and b["n"].startswith("596.6"):
            w["own"].add("お菓子・パン")
        if G.LIGHT.search(text + " " + b["p"]):
            w["own"].add("ライトノベル")

    authors = collections.defaultdict(list)
    for (key, folded), w in works.items():
        authors[key].append((folded, w))

    rows = []
    for key, items in authors.items():
        (shown, kana), _ = names[key].most_common(1)[0]
        total = sum(w["n"] for _, w in items)
        fold_name = fold(shown)
        novels = [w for _, w in items if w["form"].most_common(1)[0][0].endswith("小説")]
        default = set(hand.get(fold_name, ()))
        if not default:
            default = set(wiki_author.get(fold_name, ()))
            counts = collections.Counter(g for w in novels for g in w["own"])
            default |= {g for g, c in counts.items() if c >= 3 and c >= len(novels) * 0.3}
        # 児童書とエッセイは、本ごとの分類で決まる
        default -= {"児童書", "エッセイ"}
        for folded, w in items:
            form = w["form"].most_common(1)[0][0]
            tags = {form}
            if w["child"] * 2 > w["n"]:
                tags.add("児童書")
            if form in ("料理", "エッセイ"):
                tags |= w["own"] & {"料理", "お菓子・パン"}
            if form.endswith("小説"):
                own = w["own"] | (wiki_work.get((fold_name, folded), set()) - {"エッセイ", "児童書"})
                if own - {"ライトノベル", "恋愛", "青春", "ファンタジー", "料理", "お菓子・パン", "日常もの"}:
                    # 事件や怪談の本は、本屋や商店街が舞台でも日常の話としない
                    tags |= own - {"日常もの"}
                else:
                    tags |= own | default
                known = next((g for t, g in works_by_title.items() if folded.startswith(t)), None)
                if known:
                    tags = {form} | known | tags & {"児童書", "ライトノベル"}
                if "お菓子・パン" in tags:
                    tags.add("料理")
            # ミステリーと料理と日常ものは広く、ほかは文庫になった本と版を重ねた本を入れる
            keep = "料理" in tags or w["n"] >= 2 or tags & {"ミステリー", "日常もの"} and total >= 2
            if not tags & {"ミステリー", "料理", "日常もの"}:
                keep = w["n"] >= 3 or w["pocket"] and not tags & {"児童書", "ライトノベル"}
            if w["vanity"] and w["n"] < 4 or form == "詩歌" and w["n"] < 3:
                keep = False
            if keep:
                rows.append((w["n"], total, key, shown, kana, default, w, tags))
    rows.sort(key=lambda r: (-r[0], -r[1]))
    found = len(rows)
    if found > LIMIT:
        print(f"上限の{LIMIT}冊を超えたので、版の少ない{found - LIMIT}冊を除く")
    rows = rows[:LIMIT]

    groups = {}
    for r in rows:
        groups.setdefault(r[2], []).append(r)
    lines = [",".join(G.GENRES)]
    for group in groups.values():
        _, _, _, shown, kana, default, _, _ = group[0]
        latin = kana if re.match(r"^[\x20-\u024f]+$", kana) else ""
        lines.append(f"#{shown}\t{'' if latin else kana}\t{bits(default)}" + (f"\t{latin}" if latin else ""))
        for n, _, _, _, _, _, w, tags in group:
            title = w["t"].most_common(1)[0][0]
            yomi = "" if fold(title) == fold(w["k"]) else w["k"]
            lines.append("\t".join([title.replace("\t", " "), yomi, bits(tags), str(n)]))
    # 本がまだない作家も、国立国会図書館サーチの候補にジャンルを付けるために載せる
    shown = {fold(g[0][3]) for g in groups.values()}
    lines += [f"#{name}\t\t{bits(tags)}" for name, tags in G.BY_AUTHOR.items() if fold(name) not in shown]
    out = HERE.parent / "docs" / "data" / "books.txt"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"書誌{len(seen)} 作品{len(works)} 条件に合う{found} 採用{len(rows)} 著者{len(groups)} {out.stat().st_size / 1e6:.1f}MB")
    print("除いた書誌", dict(skipped))
    print("ジャンル", collections.Counter(g for r in rows for g in r[7]).most_common())
    fiction = [r for r in rows if any(t.endswith("小説") for t in r[7])]
    print(f"小説のうち細かいジャンルあり {sum(len(r[7] - FORMS) > 0 for r in fiction)}/{len(fiction)}")


main()
