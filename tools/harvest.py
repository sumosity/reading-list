"""国立国会図書館サーチの全件ファイルを1本ずつ読み、文学と料理の図書だけを抜き出す。

使い方: python -I -X utf8 tools/harvest.py <保存先フォルダ> [--minutes 115]
止めても、同じ保存先を指定すると続きから読む。元のファイルは保存しない。
"""
import argparse, html, http.client, json, re, time, urllib.request, zlib
from pathlib import Path
from urllib.parse import urlsplit

LIST = "https://ndlsearch.ndl.go.jp/files/oaipmhAllData/xmlList.txt"
HOST = "ndlsearch.ndl.go.jp"
PAUSE = 0.2

# 9: 文学  596: 料理  383.8: 食文化
NDC = re.compile(rb"class/ndc\d*/(9[0-9.]*|596[0-9.]*|383\.8[0-9]*)")
ID = re.compile(rb":R100000002-I([0-9A-Za-z-]+)</identifier>")
VALUE = re.compile(r"<rdf:value>(.*?)</rdf:value>", re.S)
KANA = re.compile(r"<dcndl:transcription>(.*?)</dcndl:transcription>", re.S)
NAME = re.compile(r"<foaf:name>(.*?)</foaf:name>", re.S)


def first(rx, s):
    m = rx.search(s)
    return html.unescape(m[1]).strip() if m else ""


def blocks(tag, s):
    return re.findall(rf"<{tag}>(.*?)</{tag}>", s, re.S)


def read(raw):
    head = raw[:900]
    m = ID.search(head)
    if not m or b"<setSpec>book</setSpec>" not in head:
        return None
    ndc = NDC.search(raw)
    if not ndc:
        return None
    s = raw.decode("utf-8", "replace")
    title = (blocks("dc:title", s) or [""])[0]
    volume = (blocks("dcndl:volume", s) or [""])[0]
    if not first(VALUE, title):
        return None
    return {
        "id": m[1].decode(),
        "t": first(VALUE, title), "k": first(KANA, title), "v": first(VALUE, volume),
        "a": [[first(NAME, b), first(KANA, b)] for b in blocks("dcterms:creator", s)[:4]],
        "r": [html.unescape(x).strip() for x in blocks("dc:creator", s)[:4]],
        "s": [first(VALUE, b) for b in blocks("dcndl:seriesTitle", s)[:3]],
        "p": first(NAME, (blocks("dcterms:publisher", s) or [""])[0]),
        "y": first(re.compile(r"<dcterms:issued[^>]*>(\d{4})"), s),
        "n": ndc[1].decode(),
        "g": [first(VALUE, b) for b in blocks("dcndl:genre", s)[:6]],
        "c": first(re.compile(r"<dcterms:audience>(.*?)</dcterms:audience>"), s),
        "l": first(re.compile(r"<dcterms:language[^>]*>(\w+)"), s),
    }


class Source:
    def __init__(self):
        self.conn = None

    def get(self, url):
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.hostname != HOST:
            raise ValueError("想定外の取得先: " + url)
        for wait in (5, 30, 120, 300, 600, None):
            try:
                self.conn = self.conn or http.client.HTTPSConnection(HOST, timeout=60)
                self.conn.request("GET", parts.path)
                res = self.conn.getresponse()
                body = res.read()
                if res.status == 200:
                    return zlib.decompress(body, 31)
                error = f"HTTP {res.status}"
            except (OSError, http.client.HTTPException, zlib.error) as e:
                error = repr(e)
            if self.conn:
                self.conn.close()
            self.conn = None
            print("失敗", error, "待ち", wait, flush=True)
            if wait is None:
                raise SystemExit("取得できないため終了")
            time.sleep(wait)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--minutes", type=float, default=115)
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    listing, done_file, books = (args.out / n for n in ("list.txt", "done.txt", "books.jsonl"))
    if not listing.exists():
        with urllib.request.urlopen(LIST, timeout=60) as r:
            listing.write_bytes(r.read())
    urls = listing.read_text().split()
    done = set(done_file.read_text().split()) if done_file.exists() else set()
    source, start, count, found = Source(), time.time(), 0, 0
    with books.open("a", encoding="utf-8") as out, done_file.open("a") as mark:
        for url in urls:
            name = url.rsplit("/", 1)[-1]
            if name in done:
                continue
            if time.time() - start > args.minutes * 60:
                break
            for raw in source.get(url).split(b"<record>")[1:]:
                book = read(raw)
                if book:
                    out.write(json.dumps(book, ensure_ascii=False, separators=(",", ":")) + "\n")
                    found += 1
            out.flush()
            mark.write(name + "\n")
            mark.flush()
            count += 1
            if count % 200 == 0:
                print(f"{len(done) + count}/{len(urls)} 冊{found} {(time.time() - start) / count:.2f}秒/本", flush=True)
            time.sleep(PAUSE)
    print(f"終了 {len(done) + count}/{len(urls)}", flush=True)


if __name__ == "__main__":
    main()
