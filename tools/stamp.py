"""docs/ の中身から版とファイルごとのハッシュを計算し、sw.js に書き込む。--check なら合っているかだけを調べる。"""
import hashlib
import json
import re
import sys
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
SW = DOCS / "sw.js"
DATA = "data/books.txt"
LINES = re.compile(r'const VERSION = "[^"]*";\nconst DATA = "[^"]*";\nconst FILES = \{[^}]*\};')


def main() -> int:
    text = SW.read_text(encoding="utf-8")
    files = {}
    for p in sorted(DOCS.rglob("*")):
        if not p.is_file() or p == SW or p.name == ".nojekyll":
            continue
        data = p.read_bytes()
        if p.suffix != ".png" and b"\r" in data:
            print(f"NG: {p.name} の改行をLFにする")
            return 1
        path = p.relative_to(DOCS).as_posix()
        files["./" if path == "index.html" else path] = hashlib.sha256(data).hexdigest()[:16]
    rest = LINES.sub("", text)
    data_hash = files.pop(DATA)
    version = hashlib.sha256((rest + json.dumps(files, sort_keys=True) + data_hash).encode()).hexdigest()[:12]
    new, n = LINES.subn(f'const VERSION = "{version}";\nconst DATA = "{data_hash}";\nconst FILES = {json.dumps(files, indent=2)};', text)
    if n != 1:
        print("NG: sw.js に書き込む場所がない")
        return 1
    if "--check" in sys.argv:
        print("OK" if new == text else "NG: python tools/stamp.py を実行する")
        return int(new != text)
    SW.write_text(new, encoding="utf-8", newline="\n")
    print(version)
    return 0


sys.exit(main())
