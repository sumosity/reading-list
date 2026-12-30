# 本メモ

スマホで使う読書リスト。公開先は https://sumosity.github.io/reading-list/ 。本を登録して、買った・読んだのチェックとメモを残す。1人が自分のスマホで使う。

## できること
- 本の登録：国立国会図書館サーチで題名・著者名・キーワード・出版年から探して追加、手入力、メモ帳の文章をまとめて貼り付け
- 一覧：題名・著者・出版社・メモの検索（ひらがな・カタカナ・全角半角の違いは無視）、買った・読んだでの絞り込み、並べ替え
- 本ごとの「買った」「読んだ」のチェックとメモ
- 家族に探してもらう：読みたい本の条件を文章にして送り、返事を貼り付けて登録する
- バックアップをファイルで送る・ファイルから戻す

## 構成
| 場所 | 役割 |
| --- | --- |
| `docs/` | 配信するファイルのすべて。GitHub Pagesがこのフォルダをそのまま公開する |
| `docs/core.js` | 画面に依存しない処理（検索・絞り込み・文章の読み取り・バックアップの統合） |
| `docs/app.js` | 画面と保存 |
| `docs/sw.js` | オフラインで開くためのService Worker |
| `tests/` | `core.test.mjs`は処理のテスト、`e2e.py`は画面を操作するテスト |
| `tools/stamp.py` | 配信ファイルの版を`sw.js`に書き込む |
| `tools/publish.py` | GitHubへ送り、本番に反映する |
| `tools/icons.py` | アイコンを描く |
| `.claude/skills/book-search/` | 条件に合う本をClaudeで探すスキル |

- HTML・CSS・JavaScriptだけで動く。ビルドも外部ライブラリもない
- 記録はスマホのlocalStorage（キーは`reading-list`）にだけ保存する。外部へ送るのは、本を探すときの検索語だけ
- 本の検索は、国立国会図書館サーチのAPIをスマホから直接呼ぶ。申請が要らないのは、収益を得ない利用に限られる（https://ndlsearch.ndl.go.jp/help/api ）

## 変更するとき
`docs/`を変えたら、版を書き込んでからテストし、コミットして送る。版が変わらないと、スマホに新しい画面が届かない。

```
python tools/stamp.py
node --test tests/*.test.mjs
python tests/e2e.py
git commit
python tools/publish.py
```

GitHub側はSHA-256形式のリポジトリなので、`git push`やSourceTreeでは送れない。`tools/publish.py`が変換して送る。

`docs/`の中身はすべて公開される。個人の情報や作業メモは置かない。
