# CLAUDE.md - Ranbiki (Personal AI News Curator)

## 1. プロジェクト概要
- **アプリ名:** Ranbiki（日本の伝統的な蒸留器「蘭引」に由来）
- **概要:** Mac mini上で動作するパーソナルニュース収集・要約・キュレーションWebアプリ（PWA対応）。
- **設計思想:** 外部DBは使用せず、ローカルのJSONおよびMarkdownファイルをデータストアとすることで、他環境への配布・複製を容易にする。

## 2. 技術スタックとディレクトリ構成
- **Frontend:** Next.js (App Router), TypeScript, Tailwind CSS, Framer Motion, Lucide React
- **Backend / Batch:** Python 3.11+, `feedparser`, `google-genai` (Gemini API), `pywebpush`（通知）
- **ディレクトリ構成（フラット維持）:**
  - `/data/preferences.md` : ユーザーの興味・関心プロファイル（単一ファイル上書き更新方式・最大1000文字。保存・チューニングのAI・外部AIの改善案で共通の上限は src/lib/limits.ts・Git管理外）
  - `/data/preferences.sample.md` : 関心プロファイルのひな形（`preferences.md` が無いときに使用）
  - `/data/feeds.txt` : 購読RSSのURLリスト（1行1URL）。AIが関心度で選別してフィード画面に出す候補の取得元。チューニングの提案や設定の一覧シートから追加・削除できる（Git管理外）
  - `/data/feeds.sample.txt` : 購読フィードのひな形（`feeds.txt` が無いときに使用）
  - `/data/watchlist.json` : 新着を必ずチェックしたい「フォロー中のサイト」（アプリから登録・Git管理外）
  - `/data/reader.json` : フォロー中のサイトの記事（RSSリーダー画面用・30日分。バッチが生成・Git管理外）
  - `/data/articles.json` : 取得・要約・スコア付け済みの最新記事データ（バッチが生成・Git管理外）
  - `/data/articles.sample.json` : UI確認用のダミー記事（`articles.json` が無いときに表示）
  - `/data/user_state.json` : 既読ID・保存／あとで読む記事のスナップショット・行動ログ・閲覧記録と表示実績（アプリが自動生成・Git管理外）
  - `/data/categories.json` : フィードのカテゴリ定義（id・表示名・アイコン・色・振り分けの説明）。チューニングで嗜好に合わせて変わる（Git管理外）
  - `/data/categories.sample.json` : カテゴリ定義の初期値（`categories.json` が無いときに使用）
  - `/data/summaries.json` : 候補になった全記事の要約・採点のキャッシュ（7日分。嗜好プロファイル・モデル・採点の指示が変わると作り直す・Git管理外）
  - `/data/exposure.json` : 配信済み記事のカテゴリ／配信元の記録。行動補正の分母（バッチが自動生成・Git管理外）
  - `/data/schedule.json` : 自動更新（朝・昼・夜）の時刻の計画と実行結果（`schedule.py` が自動生成・Git管理外）
  - `/data/push_keys.json` : 通知（Web Push）の送り元を証明する VAPID 鍵（通知を初めてオンにしたときにアプリが作る・パーミッション 600・Git管理外）
  - `/data/push_subscriptions.json` : 通知を受け取る端末と、端末ごとの設定（朝・昼・夜・まとめと、まとめの時刻）（アプリが書く・Git管理外）
  - `/data/push_state.json` : まとめ通知を送った日（`notify.py` が書く・Git管理外）
  - `/data/feed_proposals.json` : 外部AI（貼り付け・エージェントAPI・MCP）からの提案（購読フィード・嗜好プロファイルの改善案）の保留キュー。アプリで承認したものだけ `feeds.txt` / `watchlist.json` / `preferences.md` に入る（保留30日・決定後90日で消える・Git管理外）
  - `/scripts/fetch_news.py` : RSS取得・Gemini要約バッチ処理
  - `/scripts/safe_fetch.py` : フィードの取得。内部ネットワーク宛て（リダイレクト先を含む）を拒否してから feedparser に渡す（`fetch_news.py` から使用）
  - `/scripts/mcp/ranbiki_mcp.py` : Hermes Agent など外部AI向けの MCP サーバー（stdio・標準ライブラリのみ）。エージェントAPIを呼んで参照と提案だけを行う
  - `/scripts/notify.py` : 通知の送信（`pywebpush`）。`schedule.py` から更新の完了時と15分ごとの確認時（まとめ）に呼ばれる
  - `/scripts/publish_public.sh` : 開発用（Private）の main を公開用（Public）へ1コミットだけのPRで反映する（5章）
  - `/scripts/categories.py` : カテゴリ定義の読み込み（`fetch_news.py` / `behavior.py` から使用）
  - `/scripts/behavior.py` : 行動履歴からのスコア補正（`fetch_news.py` から使用）
  - `/scripts/schedule.py` : 1日3回の自動更新。閲覧時刻からAIが更新時刻を決め、launchd から15分ごとに呼ばれる
  - `/src/app/` : Next.js フロントエンドおよびAPI Route

## 3. UI/UX デザイン仕様（必須遵守）
- 色・角丸・モーションなどの具体値とロゴの扱いは `docs/DESIGN.md` を参照し、新しいUIもそれに合わせること。
- **テーマ:** ディープダーク背景（`#09090D` + 微細なブルー/パープル・アンビエント光）＋ 半透明パステル調の角丸カード（`rounded-3xl`）。
- **一覧レイアウト:** Androidスマホの縦画面（片手操作）に最適化された2カラム（2列）Bentoグリッド。カード右下にはカテゴリを表す大きな半透明アイコン（透かし）を配置する。
- **アニメーション:** Framer Motionを使用し、①ピル型カテゴリタブの `layoutId` スライド遷移、②記事カードのスタガー（順次）出現、③カードタップ時の記事詳細ボトムシート/モーダルの滑らかな展開アニメーションを実装する。
- **下部ナビ＆AIチャット:** 画面下部にガラスモーフィズム調のフローティングドックを配置し、「フィード（記事一覧）」「フォロー（フォロー中のサイトのRSSリーダー）」「AI嗜好チューニング（チャット入力UI）」を切り替えられるようにする。3画面の切り替えはドックのタップで行い、一覧の横スワイプはフィードのカテゴリ（フォロー画面ではサイト）の切り替えに使う。
- **設定:** ヘッダー右上の歯車から、APIキーの入力・接続テスト・モデル選択、自動更新の状況確認、通知（欲しい端末だけ・朝／昼／夜／まとめを選択）、データ件数・ログの確認ができる。

## 4. 開発ルール・検証手順
- `GEMINI_API_KEY` 未設定でもダミーの `/data/articles.sample.json` で即座にUI確認ができること。
- 認証画面、RDBMS、外部クラウドストレージへの依存は追加しないこと。
- 実装変更後は `npm run build` または型チェックを通し、ビルドエラーがないことを確認すること。

## 5. リポジトリ運用（開発は Private、公開は結果だけ）
- **開発用:** `a211chan/ranbiki-private`（Private）。イシュー・ブランチ・PR・CI・レビューはすべてこちらで行う。
- **公開用:** `a211chan/ranbiki`（Public）。**ここで開発のブランチやPRを作らない。** 検討の経緯（PR の議論・途中のコミット・セッションのURL）は公開しない。
- **反映の手順:** Private の PR を main にマージしたら、Private のクローンの main で `scripts/publish_public.sh "<見出し>"` を実行する（先に `DRY_RUN=1` で差分を確認できる）。Public に `publish/<日時>` ブランチと、1コミット・説明1行の PR ができるので、CI が通ったら Squash and merge してブランチを消す。
- **Public のコミット:** 作者は `a211chan <156017917+a211chan@users.noreply.github.com>`。メッセージは見出し1行（必要なら短い補足）だけで、検討メモ・セッションのURL・Co-Authored-By などは入れない（スクリプトがこの形で作る）。
- **2つのリポジトリのファイルは常に同じにする。** Public だけに変更を入れない。個人のデータ（`data/` の Git管理外ファイル・`.env*`）はどちらにもコミットしない（スクリプトも検出したら止まる）。
