# 本メモ

構成と変更の手順は README.md を読む。

- このリポジトリは公開されている。使う人の名前・連絡先・登録した本を、ファイルにもコミットにも書かない
- 外部のサービス・ライブラリ・ビルドを足さない。無料のまま、放っておいても動き続けることを優先する
- 保存データの形（`docs/core.js`の`makeBook`）を変えるときは、前の形の記録を読めるようにする
- 外から来た文字列は`textContent`で表示する。`innerHTML`は使わない
- 画面は白を基調にし、色と装飾を足さない。説明の文章を置かず、短い言葉だけにする。一覧は1冊1行で、一度に多くの本が見えることを優先する
- NodeはWSLにある：`wsl.exe -e bash -lc 'export PATH=$HOME/.nvm/versions/node/v22.23.2/bin:$PATH; cd /mnt/d/Git/reading-list && node --test tests/*.test.mjs'`
- `tests/e2e.py`はWindowsのPythonで動かす
