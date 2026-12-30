"""スマホの画面の大きさで、アプリを端から端まで操作して確かめる。

python tests/e2e.py [スクリーンショットの保存先] [--live]
--live を付けると、国立国会図書館サーチへの実際の検索も1回行う。
"""
import functools
import hashlib
import http.server
import re
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]
SHOTS = Path(args[0]) if args else Path(tempfile.mkdtemp())
LIVE = "--live" in sys.argv
RSS = """<rss xmlns:dc="d" xmlns:dcndl="n" xmlns:dcterms="t" xmlns:o="o"><channel><o:totalResults>3</o:totalResults>
<item><title>火車の話 &lt;img src=x onerror=alert(1)&gt;</title><dc:creator>別, 人</dc:creator><dcterms:issued>2020.1</dcterms:issued></item>
<item><title>火車</title><dcndl:titleTranscription>カシャ</dcndl:titleTranscription><dc:creator>宮部, みゆき, 1960-</dc:creator><dc:publisher>双葉社</dc:publisher><dcterms:issued>1992.7</dcterms:issued></item>
<item><title>火車</title><dcndl:titleTranscription>カシャ</dcndl:titleTranscription><dc:creator>宮部, みゆき, 1960-</dc:creator><dc:publisher>新潮社</dc:publisher><dcterms:issued>1998.2</dcterms:issued></item>
</channel></rss>"""
EMPTY = "<rss><channel></channel></rss>"


stale = set()
newer = []
DATA = (ROOT / "tests" / "books.txt").read_bytes()
DATA_LINE = f'const DATA = "{hashlib.sha256(DATA).hexdigest()[:16]}";'


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webmanifest": "application/manifest+json"}

    def do_GET(self):
        if self.path in stale:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"// old")
        elif self.path in ("/data/books.txt", "/sw.js"):
            sw = re.sub('const DATA = ".*";', DATA_LINE, (ROOT / "docs" / "sw.js").read_text(encoding="utf-8")).encode()
            sw += "".join(newer).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/plain" if "books" in self.path else "text/javascript")
            self.end_headers()
            self.wfile.write(DATA if "books" in self.path else sw)
        else:
            super().do_GET()

    def log_message(self, *_):
        pass


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=ROOT / "docs"))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://localhost:{server.server_port}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        phone = {k: v for k, v in p.devices["Pixel 7"].items() if k != "default_browser_type"}
        ctx = browser.new_context(**phone, locale="ja-JP")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        asked, said = [], []
        page.on("dialog", lambda d: (said.append(d.message), d.accept()))

        def ndl(route):
            q = parse_qs(urlsplit(route.request.url).query)
            if "from" in q:
                new = RSS.replace("火車の話 &lt;img src=x onerror=alert(1)&gt;", "東野の新刊").replace("別, 人", "東野, 圭吾").replace("2020.1", "2026.3")
                route.fulfill(body=new, content_type="text/xml", headers={"Access-Control-Allow-Origin": "*"})
                return
            # 一時保存された応答が読めないことがある
            if q.get("title") == ["火車"] and q["cnt"] == ["200"] and "火車" in asked:
                route.fulfill(body=RSS, content_type="text/xml")
                return
            asked.append(q.get("title", [""])[0])
            # 「火車」を含む条件だけに答える。誤字の「火事車」には0件を返す
            body = RSS if asked[-1] in ("火車", "火　車", "火事", "落ちる") else EMPTY
            if asked[-1] == "落ちる":
                route.abort()
            elif asked[-1] == "火車" and asked.count("火車") == 1:
                route.fulfill(status=429, headers={"Access-Control-Allow-Origin": "*"})
            else:
                route.fulfill(body=body, content_type="text/xml", headers={"Access-Control-Allow-Origin": "*"})

        if not LIVE:
            ctx.route("https://ndlsearch.ndl.go.jp/**", ndl)

        def shot(name):
            page.screenshot(path=SHOTS / f"{name}.png")

        def titles(where="#list"):
            return page.locator(f"{where} .name span").evaluate_all("l => l.map(e => e.firstChild.textContent)")

        def fits():
            wide = page.evaluate("() => [document.documentElement, ...document.querySelectorAll('dialog[open]')].some(e => e.scrollWidth > e.clientWidth)")
            assert not wide, "横にはみ出している"

        def tab(name):
            page.locator("nav").get_by_role("button", name=name).click()

        page.goto(url)
        expect(page.get_by_text("まだ本がありません")).to_be_visible()

        # まとめて登録
        tab("登録")
        page.locator("#to-bulk").click()
        page.locator("#b-paste").click()
        page.locator("#b-text").fill("・湊かなえ『告白』\n・三体\n・三体\n1. 100万回生きたねこ\n" + "\n".join(f"見本の本{i}" for i in range(9)))
        page.locator("#b-read").click()
        expect(page.locator("#b-next")).to_have_text("12冊を登録")
        entry = page.locator("#b-list .entry")
        expect(entry.nth(0).get_by_label("著者")).to_have_value("湊かなえ")
        expect(entry.nth(0).get_by_label("タイトル")).to_have_value("告白")
        expect(entry.nth(2)).to_contain_text("同じ本があります")
        shot("bulk")
        page.locator("#b-as").select_option("waiting")
        fits()
        shot("bulk")
        page.locator("#b-next").click()
        expect(page.locator("#list .check[aria-label^=購入済][aria-pressed=true]")).to_have_count(12)
        assert page.locator("#list .check[aria-label^=読了][aria-pressed=true]").count() == 0
        for name in ("告白", "三体"):
            page.get_by_role("button", name=f"購入済：{name}").click()
        assert titles()[:3] == ["告白", "三体", "100万回生きたねこ"], titles()
        assert len(titles()) == 12

        # 候補から登録
        tab("登録")
        page.locator("#a-title").type("火車")
        first = page.locator("#s-list li").first
        expect(first).to_contain_text("火車", timeout=90000)
        expect(first).to_contain_text("宮部みゆき")
        expect(page.locator("#s-cap")).to_have_text("候補")
        print("候補:", titles("#s-list")[:5])
        if not LIVE:
            assert page.locator("#s-list li").count() == 2
            assert page.locator("#s-list img").count() == 0
        # 並び替わった直後に押しても、登録しない
        page.wait_for_timeout(700)
        first.locator(".plus").click()
        expect(first.locator(".plus")).to_have_text("✓")
        page.locator("#toast-undo").click()
        expect(first.locator(".plus")).to_have_text("＋")
        first.locator(".name").click()
        expect(first.locator(".plus")).to_have_text("✓")
        fits()
        shot("add")

        # 本データから、著者とジャンルで探す
        page.locator("#a-title").fill("")
        page.locator("#a-genre").select_option("時代・歴史")
        expect(page.locator("#s-list li")).to_have_count(1)
        expect(page.locator("#s-list li")).to_contain_text("宮部みゆき")
        expect(page.locator("#s-list li")).to_contain_text("ミステリー・時代・歴史・日本の小説")
        page.locator("#a-genre").select_option("")
        page.locator("#a-author").fill("ひがしのけいご")
        expect(page.locator("#s-list li")).to_have_count(2)
        page.locator("#s-new").click()
        expect(page.locator("#s-list li")).to_have_count(4)
        expect(page.locator("#s-list li").first).to_contain_text("東野の新刊")
        page.locator("#s-star").click()
        expect(page.locator("#s-star")).to_have_text("★")
        shot("browse")
        # 入力を消すと履歴が出て、押すと新刊も一緒にすぐ出る
        page.locator("#a-author").fill("")
        expect(page.locator("#h-list li").first).to_contain_text("ひがしのけいご")
        shot("history")
        page.reload()
        tab("登録")
        page.locator("#h-list .name").first.click()
        expect(page.locator("#s-list li")).to_have_count(4)
        expect(page.locator("#s-star")).to_have_text("★")
        page.locator("#a-author").fill("")

        # まとめて登録から戻ると、候補が出直す
        page.locator("#a-title").fill("ひみつ")
        expect(page.locator("#s-list li")).to_have_count(1)
        page.locator("#to-bulk").click()
        expect(page.locator("#s-list li")).to_have_count(0)
        page.locator("#b-back").click()
        expect(page.locator("#s-list li")).to_have_count(1)
        page.locator("#a-title").fill("")

        # まとめて登録で、1冊ずつ候補と状態を選んで入れる。書きかけは開き直しても残る
        page.locator("#to-bulk").click()
        first_title, first_author = entry.nth(0).get_by_label("タイトル"), entry.nth(0).get_by_label("著者")
        first_title.fill("秘密")
        expect(first_author).to_have_value("東野圭吾")
        expect(entry.nth(0)).to_contain_text("ミステリー")
        first_title.fill("びゃくや")
        entry.nth(0).locator(".hints button", has_text="白夜行").click()
        expect(first_title).to_have_value("白夜行")
        expect(first_author).to_have_value("東野圭吾")
        # かなで入れて手が止まり、国立国会図書館サーチを待つ間に離れても、本データの本になる
        first_title.fill("びゃくやこう")
        page.wait_for_timeout(1800)
        first_title.press("Enter")
        expect(first_title).to_have_value("白夜行")
        expect(first_author).to_have_value("東野圭吾")
        entry.nth(0).get_by_label("状態").select_option("read")
        entry.nth(1).get_by_label("タイトル").fill("名もない本")
        entry.nth(1).get_by_label("タイトル").press("Enter")
        entry.nth(1).get_by_label("著者").fill("東野圭悟")
        entry.nth(1).get_by_label("著者").press("Enter")
        entry.nth(1).locator(".hints button", has_text="東野圭吾").click()
        expect(entry.nth(1).get_by_label("著者")).to_have_value("東野圭吾")
        entry.nth(1).get_by_label("状態").select_option("wanted")
        expect(page.locator("#b-as")).to_have_value("mixed")
        # 題名だけで、本データにない本の著者も国立国会図書館サーチから入る。見つからなければ手で入れられる
        if not LIVE:
            entry.nth(2).get_by_label("タイトル").fill("火車")
            entry.nth(2).get_by_label("タイトル").press("Enter")
            expect(entry.nth(2).get_by_label("著者")).to_have_value("宮部みゆき", timeout=15000)
            entry.nth(2).get_by_label("タイトル").fill("どこにもない本")
            expect(entry.nth(2).get_by_label("著者")).to_have_value("")
            entry.nth(2).get_by_label("タイトル").press("Enter")
            expect(entry.nth(2)).to_contain_text("見つかりません", timeout=20000)
            # 入力欄を離れなくても探す
            entry.nth(2).get_by_label("タイトル").fill("火　車")
            expect(entry.nth(2).get_by_label("著者")).to_have_value("宮部みゆき", timeout=15000)
            entry.nth(2).get_by_label("タイトル").fill("どこにもない本")
            entry.nth(2).get_by_label("著者").fill("手で入れた人")
        entry.nth(2).get_by_label("著者").fill("")
        entry.nth(2).get_by_label("タイトル").fill("三体")
        expect(entry.nth(2)).to_contain_text("登録済み")
        expect(page.locator("#b-next")).to_have_text("2冊を登録")
        fits()
        shot("bulk-rows")
        page.reload()
        tab("登録")
        page.locator("#to-bulk").click()
        expect(entry).to_have_count(4)
        expect(first_title).to_have_value("白夜行")
        entry.nth(1).get_by_label("この行を消す").click()
        expect(entry).to_have_count(3)
        page.locator("#toast-undo").click()
        expect(entry.nth(1).get_by_label("タイトル")).to_have_value("名もない本")
        page.locator("#b-clear").click()
        expect(entry).to_have_count(1)
        page.locator("#toast-undo").click()
        expect(entry).to_have_count(4)
        tab("一覧")
        page.locator("#state").select_option("read")
        tab("登録")
        page.locator("#b-next").click()
        expect(page.locator("#toast")).to_contain_text("2冊を登録しました")
        assert page.locator("#list li").count() == 15, "絞り込みで隠れている"
        added = page.evaluate("JSON.parse(localStorage['reading-list']).books.slice(-2).map(b => [b.title, b.author, b.bought, b.read])")
        assert added == [["白夜行", "東野圭吾", True, True], ["名もない本", "東野圭吾", False, False]], added
        # 元に戻すと、入れた行も戻る。端末の「戻る」で登録の画面に戻る
        page.locator("#toast-undo").click()
        tab("登録")
        page.locator("#to-bulk").click()
        expect(first_title).to_have_value("白夜行")
        page.locator("#b-clear").click()
        page.go_back()
        expect(page.locator("#add-form")).to_be_visible()
        assert page.evaluate("localStorage['reading-list.draft'] ?? null") is None

        # 誤字のときは、分けて探し直す
        typo = "白夜光" if LIVE else "火事車"
        page.locator("#a-title").fill(typo)
        expect(page.locator("#s-cap")).to_have_text(re.compile("もしかして|候補$"), timeout=90000)
        print(typo, "→", page.locator("#s-cap").text_content(), titles("#s-list")[:5])
        if not LIVE:
            assert asked[-3:] == ["火事車", "火事", "事車"], asked
            assert titles("#s-list")[0] == "火車"
            page.locator("#a-title").fill("落ちる")
            expect(page.locator("#s-cap")).to_have_text("検索できませんでした", timeout=20000)
            errors[:] = [e for e in errors if not re.search("ERR_FAILED|429|CORS", e)]

        # 入力したまま登録。同じ本は登録しない
        page.locator("#a-title").fill("とても長い題名の本" * 6)
        page.locator("#a-save").click()
        page.locator("#a-title").fill("三体")
        page.locator("#a-save").click()
        expect(page.locator("#toast")).to_contain_text("登録済みです")
        page.locator("#a-title").fill("")
        tab("一覧")
        assert len(titles()) == 14, titles()

        # チェック、絞り込み、元に戻す
        page.get_by_role("button", name="購入済：告白").click()
        page.get_by_role("button", name="読了：告白").click()
        page.get_by_role("button", name="購入済：三体").click()
        shot("list")
        fits()
        rows = page.evaluate("[...document.querySelectorAll('#list li')].filter(e => { const r = e.getBoundingClientRect(); return r.top >= document.querySelector('.top').getBoundingClientRect().bottom - 1 && r.bottom <= document.querySelector('nav').getBoundingClientRect().top + 1 }).length")
        assert rows >= 11, f"一度に見える本が{rows}冊しかない"
        page.locator("#query").fill("三体")
        # 「ほしい本」からは、購入済・読了のどちらを付けても外れ、元に戻せる
        page.locator("#state").select_option("wanted")
        assert titles() == []
        page.locator("#query").fill("見本の本1")
        for kind in ("購入済", "読了"):
            if kind == "購入済":
                page.locator("#state").select_option("all")
                page.get_by_role("button", name="購入済：見本の本1").click()
                page.locator("#state").select_option("wanted")
            assert titles() == ["見本の本1"], titles()
            page.get_by_role("button", name=f"{kind}：見本の本1").click()
            assert titles() == []
            page.locator("#toast-undo").click()
            assert titles() == ["見本の本1"], titles()
        page.locator("#query").fill("三体")
        page.locator("#state").select_option("waiting")
        assert titles() == ["三体"], titles()
        page.get_by_role("button", name="読了：三体").click()
        assert titles() == []
        page.locator("#toast-undo").click()
        assert titles() == ["三体"], titles()
        page.locator("#state").select_option("all")
        page.locator("#query").fill("")

        # 本データと結び付いた本を、ジャンルと著者で絞り込む
        page.locator("#genre").select_option("ミステリー")
        assert titles() == ["火車", "告白"], titles()
        shot("genre")
        page.locator("#author").select_option("湊かなえ")
        assert titles() == ["告白"], titles()
        page.locator("#genre").select_option("")
        page.locator("#author").select_option("")

        # 一覧の検索
        page.locator("#query").fill("かしゃ")
        assert titles() == ["火車"], titles()
        page.locator("#query").fill("100万回行きたねこ")
        assert (titles(), titles("#maybe")) == ([], ["100万回生きたねこ"])
        shot("maybe")
        page.locator("#query").fill("")

        # 編集と削除
        page.locator("#list .name", has_text="告白").click()
        page.evaluate("navigator.clipboard.writeText = async (t) => { window.copied = t; }")
        page.locator("#e-copy").click()
        expect(page.locator("#e-copy")).to_have_text("コピーしました")
        assert page.evaluate("window.copied") == "告白"
        chip = page.locator("#e-genres").get_by_role("button", name="青春")
        expect(page.locator("#e-genres [aria-pressed=true]")).to_have_text(["ミステリー", "日本の小説"])
        chip.click()
        expect(chip).to_have_attribute("aria-pressed", "true")
        page.locator("#e-memo").fill("友だちにすすめられた")
        for _ in range(3):
            page.locator("#e-title").press("Backspace")
        fits()
        shot("edit")
        page.locator("#e-close").click()
        expect(page.locator("#list")).to_contain_text("友だちにすすめられた")
        assert "告白" in titles(), titles()
        page.locator("#list .name", has_text="火車").click()
        page.locator("#e-title").fill("火車（文庫）")
        page.keyboard.press("Escape")
        expect(page.locator("#edit")).to_be_hidden()
        assert "火車（文庫）" in titles(), titles()
        page.locator("#list .name", has_text="三体").click()
        page.locator("#e-delete").click()
        assert "三体" not in titles()
        page.locator("#toast-undo").click()
        assert "三体" in titles()

        # 背景色は白で始まり、選んだ色が残る
        bg = "getComputedStyle(document.body).backgroundColor"
        assert page.evaluate(bg) == "rgb(255, 255, 255)"
        tab("設定")
        page.get_by_role("radio", name="黒").check()
        shot("settings")
        page.reload()
        assert page.evaluate(bg) == "rgb(21, 21, 21)"
        shot("black")
        tab("設定")
        page.get_by_role("radio", name="白").check()

        # 手で登録した本の読みを調べ、かなで見つかるようにする
        if not LIVE:
            page.evaluate("""() => {
                const d = JSON.parse(localStorage['reading-list']);
                d.books = d.books.map(b => ({ ...b, looked: b.title !== '火車（文庫）', title: b.title.replace('（文庫）', ''), yomi: '' }));
                localStorage['reading-list'] = JSON.stringify(d);
            }""")
            page.reload()
            page.locator("#query").fill("かしゃ")
            assert titles() == []
            expect(page.locator("#list")).to_contain_text("火車", timeout=15000)
            page.locator("#query").fill("")

        # 合言葉でバックアップの画面を開き、取り出したものから復元できる
        def saved():
            return page.evaluate("JSON.parse(localStorage['reading-list']).books.map(({ id, updatedAt, ...b }) => b)")
        page.evaluate("navigator.clipboard.writeText = async (t) => { window.copied = t; }")
        tab("一覧")
        page.locator("#query").fill("＠Backup")
        expect(page.locator("#backup")).to_be_visible()
        assert page.locator("#query").input_value() == ""
        fits()
        shot("backup")
        page.locator("#k-copy").click()
        expect(page.locator("#k-msg")).to_contain_text("コピーしました")
        assert "searches" not in page.evaluate("window.copied")
        page.locator("#k-all").check()
        page.locator("#k-copy").click()
        page.wait_for_timeout(200)
        assert "searches" in page.evaluate("window.copied")
        expect(page.locator("#k-msg")).to_contain_text("コピーしました")
        copied = page.evaluate("window.copied")
        with page.expect_download() as got:
            page.locator("#k-save").click()
        kept = SHOTS / "backup.txt"
        got.value.save_as(kept)
        assert kept.read_text(encoding="utf-8") == copied
        before = saved()
        page.locator("#k-text").fill("こわれた文章")
        page.locator("#k-restore").click()
        expect(page.locator("#k-msg")).to_have_text("読み取れませんでした")
        assert saved() == before
        page.locator("#k-text").fill('{"books":[{"title":"一冊だけ"},{"author":"題名なし"}],"color":"blue"}')
        page.locator("#k-restore").click()
        assert titles() == ["一冊だけ"]
        assert said[-1] == f"今の{len(before)}冊を、1冊に入れ替えますか？（読み取れない1冊は入りません）", said
        assert page.evaluate("localStorage['reading-list.bg']") == "blue"
        page.locator("#toast-undo").click()
        assert saved() == before
        # 「元に戻す」を逃しても、復元する前の内容を出せる
        page.locator("#query").fill("@backup")
        page.locator("#k-before").click()
        assert f'"title":"{before[0]["title"]}"' in page.locator("#k-text").input_value()
        page.locator("#k-close").click()
        tab("登録")
        page.locator("#a-title").fill("@backup")
        assert page.locator("#a-title").input_value() == ""
        page.locator("#k-text").fill('{"books":[{"title":"秘密","author":"東野圭吾","genres":["SF","日本の小説"]},{"title":"告白","author":"湊かなえ","genres":["SF"],"tagged":true}]}')
        page.locator("#k-restore").click()
        # 登録した本のジャンルは本データにそろえ、画面で直したジャンルは変えない
        expect(page.locator("#genre option[value=ミステリー]")).to_be_attached(timeout=15000)
        assert [b["genres"] for b in saved()] == [["ミステリー", "日本の小説"], ["SF"]], saved()
        page.locator("#query").fill("@backup")
        page.locator("#k-file").set_input_files(str(kept))
        expect(page.locator("#k-text")).to_have_value(copied)
        page.locator("#k-restore").click()
        assert saved() == before, (saved(), before)
        page.reload()

        # 新旧の混ざった配信は取り込まない。そろえば取り込む
        other = browser.new_context()
        blank = other.new_page()
        blank.goto(url + "manifest.webmanifest")
        install = """async () => {
            const w = (await navigator.serviceWorker.register('sw.js')).installing;
            await new Promise(ok => { w.onstatechange = () => /activated|redundant/.test(w.state) && ok(); });
            return w.state;
        }"""
        stale.add("/core.js")
        assert blank.evaluate(install) == "redundant"
        stale.clear()
        assert blank.evaluate(install) == "activated"
        other.close()

        # 前に戻ったときに新しい版を取り込む。入力の途中では読み直さず、空になってから読み直す
        page.evaluate("navigator.serviceWorker.ready.then(() => 0)")
        page.reload()
        page.evaluate("window.old = true")
        page.locator("#query").fill("三体")
        newer.append("\n// 新しい版")
        back = "document.dispatchEvent(new Event('visibilitychange'))"
        page.evaluate("""() => new Promise((ok) => {
            navigator.serviceWorker.addEventListener('controllerchange', ok);
            document.dispatchEvent(new Event('visibilitychange'));
        })""")
        assert page.evaluate("window.old") is True
        page.locator("#query").fill("")
        with page.expect_navigation():
            page.evaluate(back)
        assert page.evaluate("window.old ?? null") is None

        # サーバーを止めても開けて、記録が残っている
        page.evaluate("navigator.serviceWorker.ready.then(() => 0)")
        page.reload()
        server.shutdown()
        server.server_close()
        page.reload()
        assert len(titles()) == 14, titles()
        tab("登録")
        page.locator("#a-title").fill("ひみつ")
        expect(page.locator("#s-list li")).to_contain_text("東野圭吾")
        tab("一覧")

        # 保存できないときは、どの画面でも知らせ、まとめて登録の行を残す
        page.evaluate("() => { window.put = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('full'); }; }")
        tab("登録")
        page.locator("#a-title").fill("")
        page.locator("#to-bulk").click()
        entry.nth(0).get_by_label("タイトル").fill("保存できない本")
        page.locator("#b-next").click()
        expect(page.locator("#toast")).to_contain_text("保存できませんでした")
        expect(page.locator("#notices")).to_contain_text("保存できませんでした")
        expect(first_title).to_have_value("保存できない本")
        page.evaluate("() => { Storage.prototype.setItem = window.put; }")
        page.locator("#b-next").click()
        expect(page.locator("#toast")).to_contain_text("1冊を登録しました")
        page.locator("#toast-undo").click()

        # 読めない記録は残し、画面で知らせる
        page.evaluate("localStorage['reading-list'] = '{broken'")
        page.reload()
        page.reload()
        assert page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('reading-list.broken-')).length") == 1
        expect(page.get_by_text("前の記録を読み取れませんでした")).to_be_visible()
        assert page.evaluate("Object.entries(localStorage).some(([k, v]) => k.startsWith('reading-list.broken-') && v === '{broken')")

        page.locator("#query").fill("@backup")
        page.locator("#k-show").click()
        expect(page.locator("#k-text")).to_have_value("{broken")
        page.locator("#k-forget").click()
        expect(page.locator("#notices")).not_to_contain_text("読み取れませんでした")

        browser.close()
    assert not errors, errors
    print("OK")


main()
