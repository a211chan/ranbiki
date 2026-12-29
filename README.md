<p align="center">
  <img src="docs/brand/ranbiki-logo.png" alt="Ranbiki" width="480">
</p>

# Ranbiki（蘭引）

**Ranbiki 琥珀** －Kohaku－（2.0.8）

Mac mini で動かすパーソナルAIニュースキュレーター（PWA）。データは `data/` 配下のローカルファイルのみ。仕様は [CLAUDE.md](CLAUDE.md)、色やUIの決まりは [docs/DESIGN.md](docs/DESIGN.md) を参照。

**Language:** [English](#english-overview) ｜ [日本語](#開発の背景)

## English overview

**Ranbiki is a self-hosted AI news curator that you tune by chatting.** It collects articles from your RSS feeds, has Gemini summarize and score them against your interests, and shows the result as an installable web app (PWA) on your phone. It is built to run on a Mac mini at home, for one person. The name comes from *ranbiki* (蘭引), a traditional Japanese still.

> **Japanese only for now.** The interface, the AI-written summaries, and the rest of this README are in Japanese. Articles from English feeds are summarized in Japanese too.

- **Tune it by talking.** Say something like "just the key points for new gadgets" or "I also want baseball news". The AI rewrites your taste profile, adjusts the category tabs, and suggests new feeds when a topic is short on articles. Suggested feeds are added only if you approve them.
- **A taste profile you can read.** Your preferences are a short plain-text file (`data/preferences.md`), which you can read and edit yourself.
- **No ads, no unread counts.** Articles you probably missed come back once, instead of piling up as a backlog.
- **Follow the sites you never want to miss.** Their articles appear in a separate RSS reader, whatever their score.
- **No database.** Everything is stored as local JSON, Markdown, and text files under `data/`.

**What leaves your machine:** to summarize, score, and tune, Ranbiki sends article text, your taste profile, your chat messages, and a summary of your reading activity (including some article titles and the times you open the app) to the Gemini API. API usage is billed to your own key.

**Keep it private:** there is no login screen. Do not expose it directly to the internet. Reach it over a private network with HTTPS, such as [Tailscale](https://tailscale.com/).

### Quick start

You need Node.js (CI uses version 22) and Python 3.11 or later. Without an API key, the app opens with sample articles, so you can look around first.

```bash
git clone https://github.com/a211chan/ranbiki.git
cd ranbiki
npm install
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env.local   # add your GEMINI_API_KEY (optional for a first look)
npm run dev                  # open http://localhost:3000
```

To collect real articles, run `.venv/bin/python scripts/fetch_news.py`. To keep Ranbiki running and update it three times a day, run `npm run service:install` (macOS only).

See the [screenshots](#画面) below. Licensed under [MIT](LICENSE).

---

| 版 | 番号 | 主な変更 |
| --- | --- | --- |
| **琥珀** | 2.0.x | 藍×琥珀の夜モードに刷新、下のメニューを5項目に、「蒸留の一滴」の情景 |
| 無印 | 1.x | 最初の公開から琥珀の前まで |

大きな更新には名前を付け、小さな修正は番号だけを上げる。

## 開発の背景

ニュースアプリの広告が煩わしかった。それに、多くの人に向けて作られたおすすめ欄では、自分の関心とずれた記事がどうしても混ざる。
「自分ひとりの好みに100％応えてくれるニュースキュレーター」が欲しくて作ったのが Ranbiki。
自宅の Mac mini で動かし、使うのは自分のAPIキーだけ。広告も、運営側の都合で決まる並び順もない。

## 特徴

一番の特徴は、**キュレーションの調整をAIとの会話で行う**こと。「ガジェットは新製品の要点だけでいい」「プロ野球の記事も読みたい」のように話しかけると、次の3つが1回の会話でまとめて変わる。

1. **嗜好プロファイル** … AIが `data/preferences.md`（最大1000字の普通の文章）を書き直す。記事の採点はこの文章を読んで行うため、何が効いているかを自分で読めるし、手で直すこともできる。
2. **カテゴリ（タブ）の体系** … プロファイルに合うカテゴリが無ければ、AIがカテゴリを追加・整理し、記事を振り分け直す。
3. **購読フィード** … 増やしたい分野の記事が候補にほとんど無いとき、AIが購読先を提案する。提案したURLは実際にフィードを取得できたものだけを表示し、追加するかどうかは自分で選ぶ。

一般的なニュースアプリとの違い:

| | 一般的なニュースアプリ | Ranbiki |
| --- | --- | --- |
| 好みの伝え方 | 興味のあるトピックの選択、「興味なし」ボタン、閲覧履歴 | 会話で伝える（閲覧行動による補正も併用） |
| 好みの中身 | アプリの内部にあり、見えないことが多い | 普通の文章のファイルで、読めるし直せる |
| カテゴリ | アプリが決めた共通のもの | 自分の関心に合わせてAIが作り変える |
| 記事の取得元 | アプリが提携する配信元 | 自分で選んだRSS（AIの提案も確認してから追加） |
| 広告・データ | 広告あり。データはサービス側 | 広告なし。データの保存先はすべて手元の `data/` 配下 |

ほかにも、次のような工夫がある。

- **行動による補正はあくまで補助** … 開いた・保存した・見送ったという行動から加点・減点する。ただし表示回数あたりで比べ、少ない回数では大きく動かさない。会話で伝えた好みと食い違うときは、会話の内容を優先する。
- **未読をためない** … 未読の件数やバッジは出さない。画面に映ったかどうかで「見逃し」「保留」「見送り」を自動で見分け、読み逃した記事だけを控えめに出し直す。
- **必ず読むサイトは別枠** … AIの選別とは別に、フォローしたサイトの記事は「フォロー」画面のRSSリーダーですべて読める。

## 画面

開発環境で撮影した画面。記事・サイト名はすべてダミー（`example.com`）。チューニング画面のAIの返答は、実際の応答の形式に合わせて用意した例。

| 蒸留の一滴 | フィード | 調律（AIチューニング） |
| :---: | :---: | :---: |
| <img src="docs/screenshots/distill.webp" alt="蒸留の一滴" width="240"> | <img src="docs/screenshots/feed.webp" alt="フィード画面" width="240"> | <img src="docs/screenshots/tune.webp" alt="チューニング画面" width="240"> |

- **フィード** … AIが関心度で選んだ記事を、2列のカードで並べる。カードは関心度（0〜100）が高いほど大きく、85以上は注目ポイントと要約、65〜84は注目ポイント、40〜64はタイトルだけ、39以下は1行で出す。
  上のタブ（またはスワイプ）でカテゴリを切り替える。一度流し見しただけの記事は、上部の「もう一度どう？」に1回だけ戻ってくる。
  並びは関心度に鮮度を掛けた順（48時間ごとに半分）で、関心度が高くても古い記事は下がっていき、7日を過ぎるとフィードから外れる。保存した記事は「すべて」から外れ「書庫」に残る。
- **フォロー** … フォローしたサイトの記事を、関心度に関係なく新しい順・日付ごとに並べるRSSリーダー。メンテナンス予告のように日付が先の記事は「これからの予定」にまとまる。
  未読の件数やバッジは出さない。
- **調律（AIチューニング）** … AIと会話して好みを伝える画面。上部の「現在の嗜好プロファイル」で、AIが書き直した文章をいつでも確認でき、「手動で編集」で直接直すこともできる。
  候補の少ない分野を頼むと、AIが購読フィードを提案する（実在を確認できたものだけ）。カテゴリが無ければ一緒に作る。「フィードに追加」か「フォロー」を選ぶまで購読先は変わらない。

| フォロー | 記事の詳細 | 設定 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/follow.webp" alt="フォロー画面" width="240"> | <img src="docs/screenshots/detail.webp" alt="記事の詳細" width="240"> | <img src="docs/screenshots/settings.webp" alt="設定" width="240"> |

- **記事の詳細** … カードをタップすると下からシートが開き、要約と関心度の理由が読める。「保存」「あとで読む」「元記事を読む」の行動は、次回以降の並び順の補正に使う。
- **設定** … 下のメニューの「設定」から開く。Mac mini との接続・APIキー・自動更新・最終取得の状態をひと目で確認でき、APIキーの登録とモデルの切り替えもここで行う。

## 配布と接続の方針

### PWA（ストアに出さず、ブラウザから使う）

スマホで使うことが前提だが、アプリストアには出していない。ストアへの公開は審査や開発者登録などのハードルが高い。
それよりも、各自が自分の環境に依存せずに使えることを優先し、PWA（Progressive Web App：Webアプリをホーム画面に追加して、アプリのように使える仕組み）にした。

- 自分の Mac mini で動かし、スマホのブラウザから開いて「ホーム画面に追加」するだけで使える。
- 機種ごとにアプリを作り分けなくてよく、ストアの審査や更新の配信を待つ必要もない（動作確認は主に Android の Chrome で行っている）。
- インストールとオフライン動作には HTTPS での接続が必要（下記）。

### Tailscale（開発者のおすすめの接続方法）

外出先のスマホから自宅の Mac mini につなぐ方法として、開発者は [Tailscale](https://tailscale.com/) を使っている。
VPN（仮想プライベートネットワーク：離れた端末どうしを、同じ家の中のように安全につなぐ仕組み）のようにつなぐことで、
クラウドのサーバーを借りずに手軽に運用できることを優先した。

- Tailscale は Ranbiki とは別の、他社のサービス・ソフトウェア。あくまで開発者のおすすめであり、Ranbiki の動作に必須ではない。
  利用条件や料金は Tailscale の公式サイトで確認してほしい。
- 代わりに使う方法は自由。ただし、スマホから **HTTPS** で開けること（PWAの条件）と、**インターネットに直接公開しない**ことが必要。
  Ranbiki には認証画面が無く、`/api/tune` など設定を書き換えるAPIがあるため、自分の端末だけが届く経路で使うこと。
- 設定の例は下の「起動」と「常駐化（launchd）」を参照。

### Gemini API の費用（開発者の実績）

記事の要約・採点とチューニングには Gemini API を使うため、使った分だけ費用がかかる（Google の従量課金）。
費用は選ぶモデルと記事の数で大きく変わるので、以下は目安として読んでほしい。

- 開発者が約1か月使って、**約1,000円**だった。
- そのうち最初の1週間ほどは、モデルの比べ方やチューニングを何度も試したために高くついている。普段どおりに使うだけなら、もっと安く抑えられる見込み。
- 費用を抑える仕組み: 一度要約した記事は再利用して新しい記事だけを送る。自動更新は Gemini の Flex 枠（半額・返答に数分）を使う。推奨モデルは `gemini-3.8-flash`（下記「ニュース取得バッチ」）。
- **おすすめの使い方**: ニュースの取得は1日3回の自動更新（朝・昼・夜）に任せ、チューニングは週1回程度にする。
  取得のたびに新しい記事をAIに送り、チューニングで嗜好プロファイルが変わった直後は全件を採点し直すため（約320件で約0.2ドル）、
  手動の「取得」やチューニングを頻繁に行うとトークン（AIに送る文字量。料金の単位）を多く使う。この頻度なら、コストを抑えつつバランスよく使える。
- APIキーが無くても、ダミーの記事で画面を確認できる。
- 今後ローカルLLM（自分のPCで動かすAIモデル）に対応すれば、API の費用をかけずに運用できると見込んでいる（現時点では未対応）。

## ロゴ・アイコン

| マーク | アプリアイコン | ファビコン |
| :---: | :---: | :---: |
| <img src="public/ranbiki.svg" alt="三段重ね蘭引マーク" width="96"> | <img src="docs/brand/app-icon-512.png" alt="アプリアイコン" width="96"> | <img src="src/app/icon.svg" alt="ファビコン" width="48"> |
| `public/ranbiki.svg` | `/icons/{180,192,512}` | `src/app/icon.svg` / `favicon.ico` |

蘭引（江戸時代の三段重ねの蒸留器）がモチーフ。上段の蓋・中段の冷却槽・下段の器に、導管から落ちる雫で「ニュースを蒸留する」を表す。
色・使い方・ファイルの更新手順は [docs/DESIGN.md](docs/DESIGN.md#1-ブランド) を参照。

## セットアップ

```bash
npm install
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env.local   # GEMINI_API_KEY を記入（未設定でもダミーデータでUI確認可）
```

APIキーはアプリの設定（右上の歯車）からも入力できる。Google に問い合わせて有効なときだけ
`.env.local`（Git管理外・パーミッション 600）に保存し、稼働中のサーバーにも再起動なしで反映する。

## 起動

```bash
npm run dev                         # 開発
npm run build && npm run start      # 本番（Service Worker 有効）
```

スマホからは Tailscale Serve の HTTPS URL（開発者の構成の例。ほかの方法は「配布と接続の方針」を参照）（`https://<マシン名>.<tailnet>.ts.net:8443`）で開く。
443（ポート指定なしのURL）を同じマシンの別サービスが使っている場合に備え、ここでは 8443 で公開する例にしている。
PWAのインストール／オフライン動作には HTTPS が必要で、Android Chrome は素の `http://<LAN IP>` だと接続に失敗することがある。

## ニュース取得バッチ

```bash
.venv/bin/python scripts/fetch_news.py          # RSS取得 + Gemini要約・スコア付け
.venv/bin/python scripts/fetch_news.py --no-ai  # AIなし（要約=本文抜粋）
```

アプリ右上の「取得」ボタンからも実行でき、進捗はフィード上部に表示される。
要約・採点は10件ずつのバッチを Gemini に5本同時に送り、思考量は low にしている（新規170件で約40秒）。
モデルは `gemini-3.8-flash` を推奨（`gemini-4-hydrogen` と同じ40件で比べて関心度の順位相関0.92・上位12件中9件一致、費用は約1/4）。
カテゴリ（フィードのタブ）は `data/categories.json`（Git管理外。無ければ `data/categories.sample.json`）で定義し、
id・表示名・アイコン・色・振り分けの説明を持つ。並び順が優先順位とタブの順で、最後のカテゴリが受け皿。
チューニングのAIが、プロファイルにあるのに当てはまるカテゴリが無い分野（例: プロ野球 → スポーツ）を見つけると
カテゴリを追加・整理し、記事を振り分け直す取得を自動で始める（アイコン・色は決まった候補から選ばせ、3〜10個に制限）。
購読フィードを提案するときは、その記事が入るカテゴリも添える。当てはまるカテゴリが無い分野のフィードなら
AIが新しいカテゴリも一緒に提案し、ユーザーがそのフィードを「フィードに追加」「フォロー」したときに作って取得し直す
（候補の少ない分野にだけフィードを提案するので、追加しないうちに作ると空のタブになるため）。
自動更新（`schedule.py`）は Gemini の Flex 枠（半額・返答に数分）で送り、混雑や5分の時間切れなら通常の枠で送り直す。
手動の「取得」は通常の枠。
`RANBIKI_GEMINI_CONCURRENCY`（同時数）・`RANBIKI_GEMINI_THINKING`（思考量。空で既定）で変えられる。
自動更新で記事が入れ替わると、開いている画面は1分以内（裏から戻ったときは即座）に読み直す。
要約・採点の結果は候補すべてについて `data/summaries.json`（7日分・Git管理外）に保存し、2回目以降は新しく出た記事だけを
AIに送る。嗜好プロファイル・モデル・採点の指示が変わった直後の1回だけは、全件を採点し直す（約320件で約2分・約0.2ドル）。
要約と一緒に「注目ポイント」（30〜40字）も作り、一覧のカードに出す。追加前に要約した記事は採点し直さず、要約の冒頭で補う。
定期実行・手動実行・アプリからの実行が重なった場合は、後から来た方が「実行中」で終了する（`data/.fetch.lock`）。

- 購読先: `data/feeds.txt`（1行1URL・Git管理外）。無いときはひな形の `data/feeds.sample.txt` を使い、アプリで追加・削除した時点で `feeds.txt` が作られる。手で編集するなら `cp data/feeds.sample.txt data/feeds.txt` してから。
  一覧・手動追加・削除は 設定 →「購読フィードを管理」か、チューニング画面上部の「購読中 N件」から（削除は5秒間「元に戻す」で取り消せる）。
  全件読みたくなった購読は一覧の「フォローへ」で、AIに選ばせたくなったフォローは「フォローするサイト」の「購読へ」で移せる（登録し直しは不要。シートを閉じると記事を1回取り直す）。
  アプリで追加すると URL の直前に `# 名前（チューニングから追加）` / `（手動で追加）` / `（外部AIの提案から追加）` のコメントを書き、一覧の表示名と追加元バッジに使う。
  各フィードの新しい30件を候補にし、AIの関心度に鮮度を掛けた順に上位80件をフィード画面に出す
  （公開日時と初めて取得した時刻の古い方から数えて、半減期48時間・7日より前は出さない。`scripts/fetch_news.py` の `FRESH_HALF_LIFE_HOURS` / `HIDE_AFTER_DAYS`）
  （`--limit` で変更可）。フォロー中のサイトとは別物で、こちらはAIが選別する。
- 外部AIからの提案: フィードの提案と嗜好プロファイルの改善案を受け付ける。詳しくは「[外部AIからの提案](#外部aiからの提案hermesgemini)」。
- 嗜好プロファイル: `data/preferences.md`（アプリの「AIチューニング」から会話で更新。Git管理外）
  プロファイルは候補の並べ方しか変えないため、増やしたい分野の記事が候補にほとんど無いときは、
  チューニングのAIが購読フィードを最大3件提案する（実際にフィードを取得できたものだけ表示）。
  提案カードから「フィードに追加」（`feeds.txt` に追記）か「フォロー」を選べる。
  無いときはひな形の `data/preferences.sample.md` を使い、最初にチャットで更新した時点で `preferences.md` が作られる。
- 出力: `data/articles.json`（要約済みの記事はURL単位で再利用し、API呼び出しを節約。Git管理外）
  まだ一度も取得していないときは、ダミーの `data/articles.sample.json` を表示する。
- 既読・保存: `data/user_state.json`（記事を開くと既読。保存は記事ごとスナップショットするので、
  `articles.json` から消えた後も「書庫」で読める。Git管理外）

## 画面の切り替えと設定

- 画面は、下のメニュー（蒸留・一覧・調律・書庫・設定）をタップして切り替える。「蒸留」は今日の一滴を見直す（閉じた後でも開ける）。
  フィードとフォローは「一覧」の上部のボタンで切り替え（「一覧」は最後に見ていたほうを開き、もう一度押すと先頭へ戻る）、「あとで」と「保存」は「書庫」にまとめる。
- 一覧を左右にスワイプすると、上のタブを切り替えられる（左へスワイプで右隣のタブ。端のタブでは止まり、ループしない）。
  - フィード: カテゴリ（すべて → 各カテゴリ。タブの並び順どおり）
  - フォロー: サイト（すべて → あとで → 登録したサイト）
  - 書庫: あとで → 保存
  - タブの列など横にスクロールする場所・入力欄・シートの中・画面の端（OS の戻るジェスチャー）では切り替えない。
  - 選んだタブが画面外にあるときは、タブの列が自動で横にスクロールして見える位置に来る。
  - フィードとフォローを初めて開いたとき、上部に「左右にスワイプでカテゴリ（サイト）を切り替え」というヒントが一度だけ出る
    （× で閉じるか、実際にスワイプすると以後は出ない。端末のブラウザごとに記録）。
- 下のメニューの「設定」で設定を開く。
  - チェック一覧: Mac mini との接続、AI（APIキー）、自動更新（次回の時刻）、最終取得
  - AI（Gemini）: APIキーの入力・変更、接続テスト（モデル一覧の取得のみで課金なし）、使うモデルの切り替え
  - 自動更新: 朝・昼・夜の時刻とその理由、今日の実行結果、「いまの閲覧傾向で見直す」「今すぐ取得」
  - データ: 記事数・購読フィード・フォロー中のサイト・嗜好プロファイル・閲覧記録の件数、フォローするサイトの管理
  - 取得ログ（launchd の自動更新分を含む直近30行）とアプリ情報（コミット・ビルド日時）
- APIキーは画面にもAPIの応答にも一切出さない（「設定済み」かどうかだけを返す）。

## 蒸留の一滴

1日1本だけ、フィードからランダムに選んだ記事を、アプリを開いたときに見せる。

- その日の最初の自動更新が終わったときに `scripts/distill.py` が抽選する（手動の「取得」だけでは引かない）。
  関心度65以上で、まだ開いて・保存して・あとで読むに入れていない記事が対象（無ければ40以上まで広げ、それでも無ければその日は出さない）。過去30日に選んだ記事は外す。
- 雫が落ちて「今日の1滴」のカードが開く、約2.6秒の演出つき。右上の「スキップして一覧へ」は途中でも押せる。「もう一度再生」と速度の切り替え（0.5x / 1.0x / 1.5x）もある。端末の「動きを減らす」設定がオンなら、演出なしでカードを出す。
- 「スキップして一覧へ」「あとで読む」「元記事へ」のどれかで閉じると、その日はもう出さない（どの端末で開いても同じ）。閉じずにアプリを終えたときは、次に開いたときにもう一度出る。
- 一覧の表示とは別に取りに行くので、起動は遅くならない。返事が4秒より遅いとき・先に操作を始めたときは割り込まず、次に開いたときに出す。
- 状態は `data/distill_state.json`（`date`・`slot`・`articleId`・`dismissed` など。Git管理外）。表示を確かめるときは `.venv/bin/python scripts/distill.py draw --force`（同じ日に一度閉じた端末では、ブラウザのサイトデータの `ranbiki:distill:dismissed` も消す）。

## スプレッドシートへの同期（使う人だけ）

保存した記事と関心度85以上の記事を、1日1回（既定 22:00）Google スプレッドシートのカテゴリ別タブに追記できる。
そのシートを NotebookLM のソースに一度追加すれば、新しい記事が自動で入る（NotebookLM の上限に収まるよう、シートの古い行は消える。全件は `data/sync_archive.jsonl` に残る）。
設定しなければ何も送らない。手順・ブックの分け方・失敗したときの見方は [docs/sheet-sync.md](docs/sheet-sync.md)。

## フォロー（RSSリーダー）

新着を必ずチェックしたいサイトは、AIのフィードとは別の「フォロー」画面（「一覧」の見出しから切り替え）で RSS リーダーとして読む。

- 「フォロー」画面右上の追加ボタンからサイトを登録・解除（`data/watchlist.json`、Git管理外、最大30サイト）。
  サイトのURL（`https://example.com`）を入れると `<link rel="alternate">` や `/feed` `/rss.xml` などから RSS/Atom を自動で探す。
  フィードのURLを直接入れてもよい。記事詳細の「◯◯をフォロー」からも登録できる。
- フォロー中のサイトの記事は関心度に関係なくすべて `data/reader.json` に貯め（サイトごとに最新20件ずつ取り込み、30日分・最大500件）、
  フィード（`articles.json`）には入れない。要約・カテゴリは通常記事と同じく Gemini が付ける。
- 画面は新しい順・日付ごと。サイト別の絞り込みと「あとで」がある。未読の件数・印・バッジは出さない。
- 前回までに目を通した記事の手前に「前回はここまで」の区切りが入る。
- 忙しいときに流れてしまった記事（下記「保留」）と、一度も映らないまま前回の閲覧が終わった記事は、
  上部の「読みそびれたかも」に新しい順で最大3件、1回だけ戻ってくる。落ち着いて眺めて開かなかった記事は「目を通した」扱いで戻さない。
  メンテナンス予告など公開日時が未来の記事は「これからの予定」にまとまる。
- 登録するとすぐ取得を開始する。サーバーが外部へ取りに行くため、ループバック・プライベート・Tailscale などの内部アドレスは登録できない。

## あとで読む

- 記事詳細の「あとで読む」で入れる。「書庫」の「あとで」とフォロー画面の「あとで」にまとまる。
- 開くと自動で外れる。記事が取得の入れ替えで消えても読めるよう、中身ごと控えておく。
- あとで読むに入れた記事は「見送り」にはならず、興味の合図（重み+1）として行動補正に数える。

## 未読をためない仕組み

既読・未読を手で付けたり外したりする操作（スワイプ・一括既読・未読に戻す）は置かない。
既読になるのは記事を開いたときだけで、開いた記事もタイトルの明るさが少し落ちるだけ。未読の点・件数・バッジも出さない。
そのかわりカードが画面に半分以上・1秒以上映ったかを記録し、
開いていない記事を理由別に3つに分けて自動で扱う（判定は `src/lib/attention.ts`）。

| 内訳 | 判定 | 扱い |
| --- | --- | --- |
| 見逃し | 一度も画面に映っていない | 関心度75以上なら、次に開いたとき上部「見逃していた記事」に最大3件 |
| 保留 | 忙しい閲覧中に映った／落ち着いた閲覧で1回映っただけ | 上部「もう一度どう？」で1回だけ出し直す（最大3件） |
| 見送り | 落ち着いた閲覧で2回以上映って開かなかった／出し直しても開かなかった | 既読にはせず一覧の最下部「見送った記事」へ |

- 閲覧（セッション）は、アプリを開いてから5分以上離れるまで。60秒未満・流し見（1秒に1.2枚以上）・10件以上見て1件も開かない閲覧は「忙しい」とみなす。
- フォロー画面も同じ判定を使う（「読みそびれたかも」「前回はここまで」。見送りによる減点はしない）。
- 並び替えは閲覧の開始時にだけ行い、見ている途中でカードが動かないようにしている。

## 行動履歴によるスコア補正

アプリでの行動を記録し、次回の取得（自動更新・「取得」ボタン）で関心度スコアに反映する。

| 行動 | 重み | 記録タイミング |
| --- | --- | --- |
| 開いた | 1 | 記事の詳細を開いたとき |
| 元記事を読んだ | 2 | 「元記事を読む」をタップしたとき |
| 保存した | 3 | 保存したとき（保存解除で取り消し） |
| あとで読むに入れた | 1 | 記事詳細から（外すと取り消し） |
| 見送った | −0.5 | 上記「見送り」。フォロー中のサイトの記事は対象外。後で開けば取り消し |

- 分母は「実際に画面に映った記事数」（見逃しは数えない。保留は分母のみで反応0）。
- カテゴリ／配信元ごとに「表示された記事数あたりの反応」を全体平均と比べ、
  よく反応するものは加点、反応しないものは減点（カテゴリ ±15・配信元 ±8・合計 ±20 まで）。
- 表示数が少ない対象は全体平均に寄せて計算するので、1〜2回の反応で大きくは動かない。
- 行動が5件たまるまでは補正しない。記録は直近90日分を使う。
- `score = ai_score（Geminiの関心度） + boost（行動補正）`。内訳は記事詳細に表示される。
- 傾向、最近保存・元記事まで読んだ記事、見送った記事のタイトルは、Gemini の採点プロンプトにも参考情報として渡す。
- 取得せずに補正だけ計算し直す: `.venv/bin/python scripts/fetch_news.py --rescore`

## 常駐化（launchd）

Mac mini 起動・ログイン時にサーバーを自動起動し、ニュースを1日3回（朝・昼・夜）自動で取得する。

```bash
npm run service:install    # ビルド → LaunchAgents 登録 → 起動（コード更新後も再実行）
npm run service:status     # 稼働状況
npm run service:fetch      # 取得バッチを今すぐ実行
npm run service:plan       # 自動更新の時刻を今の閲覧傾向で決め直す
npm run service:restart    # サーバー再起動（再ビルドなし）
npm run service:logs       # ログ追跡（~/Library/Logs/ranbiki/）
npm run service:uninstall  # 停止・登録解除
```

| ジョブ | 内容 |
| --- | --- |
| `com.ranbiki.server` | `next start -H 127.0.0.1 -p 3000`。落ちても自動再起動 |
| `com.ranbiki.fetch` | 15分ごとに `scripts/schedule.py tick` を実行し、朝・昼・夜の予定時刻を過ぎていれば `fetch_news.py` を実行 |

- 既定では 127.0.0.1 のみで待ち受け、外部公開は Tailscale Serve 経由（`tailscale serve --bg --https=8443 3000`）。
  ポートを付けずに `tailscale serve --bg 3000` とすると、443 で公開中の別サービスがあれば上書きしてしまうので注意。
  公開先のURL（オリジン）が変わるとPWAは別アプリ扱いになるため、スマホ側で入れ直す。
  `/api/tune` など認証なしでファイルを書き換えるAPIがあるため、LANへ直接は出さない。
- ポートや確認間隔は `RANBIKI_PORT=3001 RANBIKI_TICK_SECONDS=600 npm run service:install` のように変更できる。
- `service:restart` は再ビルドしない。コードを変えたら `service:install` を実行する。

### 自動更新の時刻（AIで自動調整）

`scripts/schedule.py` が毎日最初の確認時に、直近30日の「アプリを開いた時刻」（閲覧記録）から更新時刻を決める
（計画と実行結果は `data/schedule.json`、Git管理外）。

- 時間帯: 朝 4〜11時 / 昼 11〜16時 / 夜 16〜24時。それぞれ1回ずつ、よく開く時刻の約20分前に取得が終わるようにする。
- `GEMINI_API_KEY` があれば、平日／休日別の30分刻みの分布と各時間帯で最初に開いた時刻を Gemini に渡して決めてもらう。
  時間帯から外れた答えは捨て、キーが無い・失敗したときは統計（各時間帯の早い側25%）で決める。
- 記録が少ない時間帯は 7:00 / 12:00 / 18:30。
- 予定時刻から3時間以上遅れた回（スリープ明けなど）は見送り、複数たまっていたら最後の1回だけ実行する。
  予定の40分前以降に手動で取得していれば、その回は済んだことにする。
- LaunchAgent はユーザーのログイン中のみ動く。無人運用する場合は Mac mini の自動ログインを有効にしておく。

## 通知（欲しい人だけ）

設定（右上の歯車）の「通知（この端末）」で、通知を受け取りたい端末だけが登録する。登録しなければ何も届かない。
端末ごとに、受け取るものを次から選ぶ（すべてオンでも1日最大7回）。

| 種類 | 届くタイミング | 内容 |
| --- | --- | --- |
| 朝・昼・夜 | その回の自動更新が終わったとき | 新着の件数と注目の見出し2件。失敗したときも知らせる |
| フォローの新着 | 自動更新（朝・昼・夜）で、フォロー中のサイトに新着があったとき。無ければ届かない | サイト名と新着の見出し3件まで。タップするとフォローを開く |
| 今日のまとめ | 選んだ時刻（6:00〜23:30、30分刻み。既定は21:00） | その日の更新回数・新着の件数と、未読の注目記事3件 |

- はじめてオンにした端末は「今日のまとめ」だけがオン。手動の「今すぐ取得」では通知しない（そのとき取り込んだ記事は、次の自動更新でも新着に数えない）。
- 「フォローの新着」は、「フォローするサイト」の一覧のベルでサイトごとに外せる（全端末に共通）。フォローする前に公開された記事は知らせない。
- 仕組みは Web Push。Mac mini の `scripts/notify.py` が、Google（Android）や Apple（iPhone）のプッシュサービスへ送る。
  Mac mini からは外向きに送るだけなので、Tailscale のままで使える（外部への公開は不要）。通知を受け取るだけならスマホは Tailscale につながっていなくてよい。
  通知の中身は暗号化され、プッシュサービスからは読めない。
- **iPhone・iPad**: iOS 16.4 以降で、Safari の共有ボタンから「ホーム画面に追加」したアプリから設定する（Safari のタブでは使えない）。
- **Android**: Chrome で HTTPS で開いていれば、そのまま使える。
- 送信には `pywebpush`（`requirements.txt`）が必要。導入済みの環境では `.venv/bin/pip install -r requirements.txt` を実行し直す。
- 送り元を証明する鍵（VAPID鍵）は、通知を初めてオンにしたときに `data/push_keys.json`（Git管理外・パーミッション 600）に作られる。
  この鍵を作り直すと、登録済みの端末はオンにし直しが必要になる。
- プッシュサービスへ伝える連絡先は、既定では `https://a211chan.github.io`。自分のものにするときは `.env.local` に
  `RANBIKI_PUSH_CONTACT=mailto:you@example.com` を書く。

## 外部AIからの提案（Hermes・Gemini）

普段の採点・チューニングを安いモデルやローカルLLMで動かしているとき、嗜好プロファイルの作りを
別のAI（Pro契約の Gemini アプリ、Mac mini で動かす Hermes Agent など）に補強してもらうための受け口。
**どの経路も保留に入るだけで、反映はアプリで本人が承認したときだけ**（`data/feed_proposals.json`・Git管理外）。

| 提案の種類 | 貼り付け（Gemini アプリなど） | エージェント（Hermes など） | 承認する場所 |
|---|---|---|---|
| 嗜好プロファイルの改善案（全文） | チューニング画面の「別のAIが書いたプロファイル案を貼り付ける」。「依頼文をコピー」で、いまのプロファイルと最近読んだ記事の一覧を別のAIに渡せる | MCP の `get_profile_context` → `propose_profile` | チューニング画面のカード（差分表示・手直し・見送る。反映後は元に戻せる） |
| 購読フィード | 一覧シートの「別のAIの返答を貼り付けて取り込む」（URLを拾って確かめる） | MCP の `list_feeds` → `propose_feed` | 一覧シートのカード（ドメイン・最新記事3件を見て、フィードに追加／フォロー／見送る） |
| 投稿の少ないフィードの代わり・追加 | — | MCP の `get_feed_stats` → `propose_feed`（`related_feed`・`kind`）。週1の定期実行の手順は [docs/hermes-feed-scout.md](docs/hermes-feed-scout.md) | 同じカード。「◯◯の代わりとして」と出て、代わりなら追加と同時に元のフィードの購読をやめることもできる |

- 取得バッチが購読フィードごとの直近30日の投稿数・関心度を `data/feed_stats.json`（Git管理外）に書く。購読一覧シートに「30日 N件 · 関心 M」と出て、関心度が高いのに投稿が少ないもの（30日4件以下・関心70以上）は色が変わる
- エージェントからは、見送った・期限切れになった提案と同じフィードを90日間受け付けない
- 保留は全体で20件・プロファイル改善案は5件まで。30日で期限切れ、決定後90日で記録も消える。同じ送り手の新しい改善案が来たら、古い保留は置き換わる
- プロファイルは最大1000文字（保存・チューニングのAI・改善案で共通。`src/lib/limits.ts`）。改善案の本文は改行以外の制御文字・双方向制御文字を除いて保存する
- 反映すると嗜好プロファイルが変わるので、次回の取得で全記事を採点し直す

### エージェントAPIを有効にする

`.env.local` に `RANBIKI_AGENT_TOKENS` を書いてサーバーを再起動する（`npm run service:install`）。未設定なら `/api/agent/*` は 404 で、口は開かない。

```bash
echo "RANBIKI_AGENT_TOKENS=hermes=$(openssl rand -hex 32)" >> .env.local
```

- トークンは `名前=トークン`（32文字以上）をカンマ区切り。名前は提案カードに「外部AI: 名前」と出る
- トークンごとに1時間10件まで。エージェントにできるのは参照と提案だけ（削除・承認・カテゴリ作成はできない）
- `get_profile_context` は直近14日に開いた・保存した記事のタイトル・配信元・カテゴリを渡す。エージェントがクラウドのモデルを使う場合、それらが外部に送られる点に注意

### Hermes Agent に MCP サーバーを渡す

`scripts/mcp/ranbiki_mcp.py` は標準ライブラリだけで動く stdio の MCP サーバー。Hermes の `config.yaml`（プロファイルを分けているならそのプロファイルの設定）に追加し、`/reload mcp` する。

```yaml
mcp_servers:
  ranbiki:
    command: "python3"
    args: ["/Users/<you>/dev/ranbiki/scripts/mcp/ranbiki_mcp.py"]
    env:
      RANBIKI_URL: "http://127.0.0.1:3000"
      RANBIKI_AGENT_TOKEN: "${env:RANBIKI_AGENT_TOKEN}"   # ~/.hermes/.env に .env.local と同じトークンを書く
    tools:
      include: [get_profile_context, propose_profile, list_feeds, get_feed_stats, propose_feed, list_proposals]
```

Hermes にはターミナル（シェル）を渡さず、この道具だけにする。ターミナルがあると、認証の無いアプリ用API（`/api/preferences` など）を直接呼べてしまう。

### 取得バッチの内部アドレス拒否

`scripts/fetch_news.py` はフィードを `scripts/safe_fetch.py` 経由で取得し、最初のURLとリダイレクトの各段で
宛先が内部ネットワーク（ループバック・プライベート・リンクローカル・100.64.0.0/10 など）なら取りに行かない。
自宅の RSSHub など内部のフィードをわざと購読しているときは、`.env.local` に `RANBIKI_ALLOW_PRIVATE_FEEDS=1` を書く。

## API

| Method | Path | 内容 |
| --- | --- | --- |
| GET / POST | `/api/distill` | 今日の「蒸留の一滴」（まだ閉じていないときだけ）を返す／閉じたことを記録する |
| GET | `/api/articles` | `data/articles.json`（無ければ `articles.sample.json`）を返す |
| GET / PUT | `/api/preferences` | 嗜好プロファイルの取得・上書き |
| GET / POST | `/api/state` | 既読・保存の取得 / 更新（`read` `save` `unsave` `later` `unlater` `click` `session`） |
| GET | `/api/reader` | フォロー中のサイトの記事（新しい順。登録解除したサイトの分は除外） |
| GET / POST / PATCH / DELETE | `/api/watchlist` | フォロー中のサイトの一覧 / 登録（`{ url, name? }`、フィード自動検出） / 新着の通知の切り替え（`{ id, notify }`） / 解除（`{ id }`） |
| POST | `/api/sources/move` | 登録済みの配信元を購読フィードとフォローの間で移す（`{ feed, to: "feed" \| "follow" }`） |
| GET / POST | `/api/fetch` | 取得バッチの進捗取得 / 開始（実行中なら 409） |
| POST | `/api/tune` | `{ message, history }` から嗜好を更新（キー未設定時は追記のみ）。`suggestions` に購読フィードの提案 |
| GET / POST / DELETE | `/api/feeds` | 購読フィードの一覧（`{ entries: [{ url, name, host, origin, candidates }], max, usingSample }`） / 追加（`{ url, name?, origin? }`、フィード自動検出・内部ネットワーク宛ては拒否） / 削除（`{ url }`。アプリが書いた直前のコメント行も消す） |
| GET / POST / PATCH | `/api/proposals` | 外部AIの提案の一覧 / 貼り付け取り込み（`{ text }` はURLを確かめて保留へ、`{ type: "preferences", text }` はプロファイル案） / 決定（`{ id, action: "feed" \| "follow" \| "reject" \| "apply" \| "revert", text?, removeRelated? }`） |
| GET | `/api/agent/feeds` | エージェント用: 購読中のフィードとフォロー中のサイト（`Authorization: Bearer`） |
| GET / POST | `/api/agent/preferences` | エージェント用: プロファイル・カテゴリ・直近の行動（参照） / 改善案（`{ text, reason }`、保留に入るだけ） |
| GET | `/api/preferences/brief` | 別のAIにプロファイルの書き直しを頼む依頼文 |
| GET | `/api/agent/feed-stats` | エージェント用: 購読フィードごとの直近30日の投稿数・関心度と、関心度が高いのに投稿が少ないフィード（`candidates`） |
| GET / POST | `/api/agent/proposals` | エージェント用: 自分の提案の状態 / 提案（`{ url, name, reason, related_feed?, kind?: "alternative" \| "additional" }`、保留に入るだけ） |
| GET | `/api/settings` | 設定画面用の状態（AIの設定有無・自動更新の計画と実行結果・データ件数・取得ログ）。キーは含まない |
| POST | `/api/settings/gemini` | `{ action: "test", model? }` 接続テスト / `{ action: "save", key?, model? }` 確認して保存 |
| POST | `/api/settings/schedule` | 自動更新の時刻を決め直す |
| POST | `/api/push` | 通知。`{ action: "status", endpoint? }` / `{ action: "save", subscription, prefs, label? }` / `{ action: "remove", endpoint }` / `{ action: "test", endpoint }` |
| GET | `/api/health` | 接続確認（Service Worker はキャッシュしない） |

## ライセンス

[MIT](LICENSE)
