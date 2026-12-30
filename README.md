# 本メモ

スマホで使う読書リスト。公開先は https://sumosity.github.io/reading-list/ 。本を登録して、買った・読んだのチェックとメモを残す。1人が自分のスマホで使う。

## できること
- 一覧：1冊1行。検索、絞り込み、並べ替え、「買った」「読んだ」のチェック。押すとタイトル・著者・メモを直せる
- 登録：タイトルか著者を入れると、国立国会図書館サーチの候補が出る。そのままの登録と、1行1冊のまとめて登録もできる
- 設定：背景色

検索は、全角半角・ひらがなカタカナ・長音・小さいかな・旧字体の違いを無視し、少しの誤字は「もしかして」に出す。登録した本の読みは、アプリを開いている間に国立国会図書館サーチで調べ、かなでも探せるようにする。

## 構成
| 場所 | 役割 |
| --- | --- |
| `docs/` | 配信するファイルのすべて。GitHub Pagesがこのフォルダをそのまま公開する |
| `docs/core.js` | 画面に依存しない処理（検索・絞り込み・文章の読み取り・候補の並べ方） |
| `docs/app.js` | 画面と保存 |
| `docs/sw.js` | オフラインで開くためのService Worker |
| `tests/` | `core.test.mjs`は処理のテスト、`e2e.py`は画面を操作するテスト |
| `tools/stamp.py` | 配信ファイルの版を`sw.js`に書き込む |
| `tools/publish.py` | GitHubへ送り、本番に反映する |
| `tools/icons.py` | アイコンを描く |

- HTML・CSS・JavaScriptだけで動く。ビルドも外部ライブラリもない
- 記録はスマホのlocalStorage（キーは`reading-list`）にだけ保存する。外部へ送るのは、本と読みを探すときのタイトルと著者だけ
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
