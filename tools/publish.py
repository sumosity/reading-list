"""コミット済みの main をGitHubへ送る。送ると、数分で本番の画面に反映される。

GitHub側のリポジトリはSHA-256形式、手元はSHA-1形式なので、git pushでは送れない。
手元の履歴を一時フォルダでSHA-256形式に変換して送る。同じ履歴の変換結果は毎回同じになる。
"""
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "https://github.com/sumosity/reading-list.git"


def git(*args, cwd=ROOT, **kw):
    return subprocess.run(["git", *args], cwd=cwd, check=True, **kw)


if git("status", "--porcelain", capture_output=True).stdout.strip():
    sys.exit("コミットしていない変更がある")
if len(set(git("rev-parse", "HEAD", "main", capture_output=True, text=True).stdout.split())) != 1:
    sys.exit("main を開いていない")
if subprocess.run([sys.executable, str(ROOT / "tools" / "stamp.py"), "--check"]).returncode:
    sys.exit(1)

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    git("init", "-q", "--object-format=sha256", "-b", "import", tmp)
    history = git("fast-export", "main", capture_output=True).stdout
    git("fast-import", "--quiet", cwd=tmp, input=history)
    git("push", URL, "main:main", cwd=tmp)
