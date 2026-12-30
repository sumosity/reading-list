# 本メモ

スマホで使う読書リスト。公開先は https://sumosity.github.io/reading-list/ 。本を登録して、購入済・読了のチェックとメモを残す。1人が自分のスマホで使う。

## できること
- 一覧：1冊1行。検索、ジャンル・著者・状態での絞り込み、並べ替え、「購入済」「読了」のチェック。タイトル順は五十音の行ごと、著者順は著者ごとに見出しを付ける。押すとタイトル・著者・ジャンル・メモを直せる
- 登録：タイトル・著者・ジャンルのどれかを入れると、同梱の本データから候補が出る。本データにない題名は国立国会図書館サーチで探す。登録した本には、著者・読み・ジャンル（複数）が付く。そのままの登録と、1行1冊のまとめて登録もできる。探した条件は履歴に残り、お気に入りにできる。著者の新刊（去年以降）は、ボタンを押したときに国立国会図書館サーチで探す
- 設定：背景色
- バックアップ：一覧の検索欄か登録のタイトル欄に`@backup`と入れると画面が開く。本・検索の履歴・背景色を、コピーかファイルで取り出せる。貼り付けるかファイルを開いて「復元」を押すと、今の内容と入れ替わる

検索は、全角半角・ひらがなカタカナ・長音・小さいかな・旧字体の違いを無視し、少しの誤字は「もしかして」に出す。登録した本の読みは、アプリを開いている間に国立国会図書館サーチで調べ、かなでも探せるようにする。

## 構成
| 場所 | 役割 |
| --- | --- |
| `docs/` | 配信するファイルのすべて。GitHub Pagesがこのフォルダをそのまま公開する |
| `docs/core.js` | 画面に依存しない処理（検索・絞り込み・文章の読み取り・候補の並べ方） |
| `docs/library.js`、`docs/worker.js` | 本データの検索。画面を止めないよう別スレッドで動く |
| `docs/data/books.txt` | 本データ。ミステリーと料理は広く、ほかの文学は文庫になった本と版を重ねた本を入れる。日本語で出た本だけ |
| `docs/app.js` | 画面と保存 |
| `docs/sw.js` | オフラインで開くためのService Worker |
| `tests/` | `core.test.mjs`と`library.test.mjs`は処理のテスト、`e2e.py`は画面を操作するテスト |
| `tools/stamp.py` | 配信ファイルの版を`sw.js`に書き込む |
| `tools/publish.py` | GitHubへ送り、本番に反映する |
| `tools/harvest.py`、`tools/wikidata.py`、`tools/genres.py`、`tools/build_db.py` | 本データを作る |
| `tools/icons.py` | アイコンを描く |

- HTML・CSS・JavaScriptだけで動く。ビルドも外部ライブラリもない
- 記録はスマホのlocalStorage（キーは`reading-list`）にだけ保存する。検索の履歴は`reading-list.searches`に置く。外部へ送るのは、本と読みを探すときのタイトルと著者だけ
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

本データを新しくするときは、保存先のフォルダを決めて次を順に動かす。`harvest.py`は合わせて約6時間かかり、止めても続きから再開する。

```
python -I -X utf8 tools/harvest.py <保存先>
python -I -X utf8 tools/wikidata.py <保存先>
python -I -X utf8 tools/build_db.py <保存先>
```

ジャンルは、分類番号、題名と文庫名の言葉、作家の専門から自動で付ける。決め方は`tools/genres.py`にある。元のデータは国立国会図書館の書誌（CC BY 4.0）とWikidata（CC0）で、出典は設定の画面に出す。

GitHub側はSHA-256形式のリポジトリなので、`git push`やSourceTreeでは送れない。`tools/publish.py`が変換して送る。

`docs/`の中身はすべて公開される。個人の情報や作業メモは置かない。
