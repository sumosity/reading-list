# 読みたい本

構成と変更の手順は README.md を読む。

- このリポジトリは公開されている。使う人の名前・連絡先・登録した本・条件の文章を、ファイルにもコミットにも書かない
- 外部のサービス・ライブラリ・ビルドを足さない。無料のまま、放っておいても動き続けることを優先する
- 保存データの形（`docs/core.js`の`makeBook`）を変えるときは、前の形の記録とバックアップを読めるようにする
- 外から来た文字列は`textContent`で表示する。`innerHTML`は使わない
- 画面の文言は、スマホに不慣れな人が読んで次の操作が分かる言葉にする。文字は1.125rem以上、ボタンの高さは3rem以上を目安にする
- NodeはWSLにある：`wsl.exe -e bash -lc 'export PATH=$HOME/.nvm/versions/node/v22.23.2/bin:$PATH; cd /mnt/d/Git/reading-list && node --test tests/*.test.mjs'`
- `tests/e2e.py`はWindowsのPythonで動かす
