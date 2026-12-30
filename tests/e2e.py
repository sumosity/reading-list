"""スマホの画面の大きさで、アプリを端から端まで操作して確かめる。

python tests/e2e.py [スクリーンショットの保存先] [--live]
--live を付けると、国立国会図書館サーチへの実際の検索も1回行う。
"""
import functools
import http.server
import sys
import tempfile
import threading
from pathlib import Path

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


stale = set()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webmanifest": "application/manifest+json"}

    def do_GET(self):
        if self.path in stale:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"// old")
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
        mode = {"value": "ok"}

        def ndl(route):
            if mode["value"] == "ok":
                route.fulfill(body=RSS, content_type="text/xml", headers={"Access-Control-Allow-Origin": "*"})
            else:
                route.abort()

        if not LIVE:
            ctx.route("https://ndlsearch.ndl.go.jp/**", ndl)

        def shot(name):
            page.screenshot(path=SHOTS / f"{name}.png")

        def titles():
            return page.locator("#list strong").all_text_contents()

        def fits():
            wide = page.evaluate("() => [document.documentElement, ...document.querySelectorAll('dialog[open]')].some(e => e.scrollWidth > e.clientWidth)")
            assert not wide, "横にはみ出している"

        page.goto(url)
        expect(page.get_by_text("まだ本がありません")).to_be_visible()
        shot("01-first")

        # メモ帳から移す
        page.get_by_role("button", name="メモ帳から移す").click()
        page.locator("#p-text").fill("・告白 / 湊かなえ\n・三体\n・三体\n1. 100万回生きたねこ")
        page.get_by_role("button", name="次へ").click()
        expect(page.locator("#p-save")).to_have_text("3冊を登録する")
        fits()
        shot("02-paste")
        page.locator("#p-save").click()
        assert titles() == ["告白", "三体", "100万回生きたねこ"], titles()

        # さがして追加
        page.locator("#open-add").click()
        shot("03-find")
        page.locator("#s-title").fill("火車")
        page.locator("#s-title").press("Enter")
        first = page.locator("#s-list li").first
        expect(first).to_be_visible(timeout=65000)
        print("検索結果:", page.locator("#s-list strong").all_text_contents()[:5], page.locator("#s-status").text_content())
        if not LIVE:
            assert page.locator("#s-list li").count() == 2
            expect(first).to_contain_text("宮部みゆき")
            expect(first).to_contain_text("1998年")
            assert page.locator("#s-list img").count() == 0
        first.get_by_role("button").click()
        expect(first.get_by_role("button")).to_have_text("登録ずみ")
        page.locator("#toast-undo").click()
        expect(first.get_by_role("button")).to_have_text("追加")
        assert len(titles()) == 3, titles()
        first.get_by_role("button").click()
        expect(first.get_by_role("button")).to_have_text("登録ずみ")
        fits()
        shot("04-results")
        if not LIVE:
            mode["value"] = "down"
            page.locator("#find-form button[type=submit]").click()
            expect(page.locator("#s-status")).to_contain_text("いまは検索できませんでした")
            errors[:] = [e for e in errors if "ERR_FAILED" not in e]

        # 自分で書く。同じ本は登録しない
        page.locator("#t-hand").click()
        page.locator("#h-title").fill("とても長い題名の本" * 6)
        page.locator("#hand-form button").click()
        page.locator("#h-title").fill("三体")
        page.locator("#hand-form button").click()
        expect(page.locator("#toast")).to_contain_text("もう登録されています")
        page.locator("#add [data-close]").click()
        assert len(titles()) == 5, titles()

        # チェックと絞り込み、元に戻す
        page.get_by_role("button", name="買った：告白").click()
        page.get_by_role("button", name="読んだ：告白").click()
        page.get_by_role("button", name="買った：三体").click()
        shot("05-list")
        fits()
        page.locator("#f-bought").select_option("yes")
        page.locator("#f-read").select_option("no")
        assert titles() == ["三体"], titles()
        page.get_by_role("button", name="読んだ：三体").click()
        assert titles() == []
        page.locator("#toast-undo").click()
        assert titles() == ["三体"], titles()
        page.locator("#f-bought").select_option("all")
        page.locator("#f-read").select_option("all")
        page.locator("#query").fill("かしゃ")
        assert titles()[0] == "火車", titles()
        page.locator("#query").fill("")

        # メモと削除
        page.locator("#list .open", has_text="告白").click()
        page.locator("#e-memo").fill("友だちにすすめられた")
        for _ in range(3):
            page.locator("#e-title").press("Backspace")
        fits()
        shot("06-edit")
        page.locator("#edit [data-close]").click()
        expect(page.locator("#list")).to_contain_text("友だちにすすめられた")
        assert "告白" in titles(), titles()
        page.locator("#list .open", has_text="火車").click()
        page.locator("#e-title").fill("火車（文庫）")
        page.keyboard.press("Escape")
        expect(page.locator("#edit")).to_be_hidden()
        assert "火車（文庫）" in titles(), titles()
        page.locator("#list .open", has_text="三体").click()
        page.locator("#e-delete").click()
        assert "三体" not in titles()
        page.locator("#toast-undo").click()
        assert "三体" in titles()

        # バックアップして、空の状態から戻す
        before = page.evaluate("JSON.parse(localStorage['reading-list']).books")
        page.locator("#open-settings").click()
        shot("07-settings")
        page.evaluate("navigator.canShare = undefined")
        with page.expect_download() as d:
            page.locator("#backup").click()
        file = SHOTS / "backup.txt"
        d.value.save_as(file)
        page.evaluate("localStorage.clear()")
        page.reload()
        expect(page.get_by_text("まだ本がありません")).to_be_visible()
        page.locator("#open-settings").click()
        page.locator("#restore").set_input_files(file)
        expect(page.locator("#restore-result")).to_contain_text("5冊を追加")
        page.locator("#settings [data-close]").click()
        assert page.evaluate("JSON.parse(localStorage['reading-list']).books") == before

        # 新旧の混ざった配信は取り込まない。そろえば取り込む
        other = browser.new_context()
        tab = other.new_page()
        tab.goto(url + "manifest.webmanifest")
        install = """async () => {
            const w = (await navigator.serviceWorker.register('sw.js')).installing;
            await new Promise(ok => { w.onstatechange = () => /activated|redundant/.test(w.state) && ok(); });
            return w.state;
        }"""
        stale.add("/core.js")
        assert tab.evaluate(install) == "redundant"
        stale.clear()
        assert tab.evaluate(install) == "activated"
        other.close()

        # サーバーを止めても開けて、記録が残っている
        page.evaluate("navigator.serviceWorker.ready.then(() => 0)")
        page.reload()
        server.shutdown()
        server.server_close()
        page.reload()
        assert len(titles()) == 5, titles()

        # 読めない記録は残し、画面で知らせる
        page.evaluate("localStorage['reading-list'] = '{broken'")
        page.reload()
        page.reload()
        assert page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('reading-list.broken-')).length") == 1
        expect(page.get_by_text("前の記録を読み取れませんでした")).to_be_visible()
        assert page.evaluate("Object.entries(localStorage).some(([k, v]) => k.startsWith('reading-list.broken-') && v === '{broken')")

        # 暗い配色と、文字を大きくした表示
        page.evaluate("b => { localStorage.clear(); localStorage['reading-list'] = JSON.stringify({ books: b }) }", before)
        page.emulate_media(color_scheme="dark")
        page.reload()
        page.evaluate("document.documentElement.style.fontSize = '22px'")
        fits()
        shot("08-dark-large")
        browser.close()
    assert not errors, errors
    print("OK")


main()
