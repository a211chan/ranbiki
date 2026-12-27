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
  - `/data/watchlist.json` : 新着を必ずチェックしたい「フォロー中のサイト」（アプリから登録。`notify: false` は新着の通知から外したサイト・Git管理外）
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
  - `/data/push_subscriptions.json` : 通知を受け取る端末と、端末ごとの設定（朝・昼・夜・フォローの新着・まとめと、まとめの時刻）（アプリが書く・Git管理外）
  - `/data/push_state.json` : まとめ通知を送った日（`notify.py` が書く・Git管理外）
  - `/data/feed_proposals.json` : 外部AI（貼り付け・エージェントAPI・MCP）からの提案（購読フィード・嗜好プロファイルの改善案）の保留キュー。アプリで承認したものだけ `feeds.txt` / `watchlist.json` / `preferences.md` に入る（保留30日・決定後90日で消える・Git管理外）
  - `/data/feed_stats.json` : 購読フィードごとの直近30日の投稿数・関心度（取得バッチが `feed_stats.py` で書く。外部AIが投稿の少ないフィードの代わりを探す材料・Git管理外）
  - `/data/distill_state.json` : 「蒸留の一滴」（1日1本、起動時に見せる記事）の抽選結果（date・slot・articleId）と、閉じた記録 dismissed（`distill.py` が抽選し、アプリは dismissed だけ更新・Git管理外）
  - `/data/sync_state.json` : スプレッドシートへ送り終えた記事のIDと直近の結果（`sheet_sync.py` が書く・Git管理外）
  - `/data/sync_archive.jsonl` : スプレッドシートへ送った記事の全件の記録。シートは NotebookLM の上限に収めるため古い行から消える（`sheet_sync.py` が追記・Git管理外）
  - `/data/notebook_map.json` : カテゴリ → スプレッドシートのブック・タブの対応。初回の同期で作られ、手で編集してブックを分けられる（Git管理外）
  - `/scripts/fetch_news.py` : RSS取得・Gemini要約バッチ処理
  - `/scripts/feed_stats.py` : 購読フィードごとの投稿数・関心度の集計（`fetch_news.py` から使用）
  - `/scripts/safe_fetch.py` : フィードの取得。内部ネットワーク宛て（リダイレクト先を含む）を拒否してから feedparser に渡す（`fetch_news.py` から使用）
  - `/scripts/mcp/ranbiki_mcp.py` : Hermes Agent など外部AI向けの MCP サーバー（stdio・標準ライブラリのみ）。エージェントAPIを呼んで参照と提案だけを行う
  - `/scripts/notify.py` : 通知の送信（`pywebpush`）。`schedule.py` から更新の完了時と15分ごとの確認時（まとめ）に呼ばれる
  - `/scripts/distill.py` : 「蒸留の一滴」の抽選（1日1回）。`schedule.py` から更新の完了時に呼ばれる
  - `/scripts/sheet_sync.py` : 保存した記事と関心度85以上の記事を1日1回スプレッドシートへ追記（任意）。`schedule.py` から15分ごとの確認時に呼ばれる
  - `/scripts/gas/Code.gs` : 上の受け側（Google Apps Script のウェブアプリ）。手順は `docs/sheet-sync.md`
  - `/scripts/publish_public.sh` : 開発用（Private）の main を公開用（Public）へ1コミットだけのPRで反映する（5章）
  - `/scripts/categories.py` : カテゴリ定義の読み込み（`fetch_news.py` / `behavior.py` から使用）
  - `/scripts/behavior.py` : 行動履歴からのスコア補正（`fetch_news.py` から使用）
  - `/scripts/schedule.py` : 1日3回の自動更新。閲覧時刻からAIが更新時刻を決め、launchd から15分ごとに呼ばれる
  - `/public/art/` : 差し替え用の挿絵（任意。`docs/gemini-image-prompts.md`）
  - `/src/app/` : Next.js フロントエンドおよびAPI Route
  - `/tests/` : 単体テスト（`npm test`。画面側は `node --test`、バッチ側は `unittest`。外部へは接続しない）

## 3. UI/UX デザイン仕様（必須遵守）
- 色・角丸・モーションなどの具体値とロゴの扱いは `docs/DESIGN.md` を参照し、新しいUIもそれに合わせること。
- **テーマ:** 藍×琥珀の夜モード（背景 `#141D26`・面 `#1B2530`・藍の細い罫線・生成り色の文字）。琥珀は選択中・主ボタン・関心度・注目ポイント、朱は関心度の印と注意にだけ使う。見出し・記事タイトル・数字は明朝。カテゴリの札は琥珀でそろえ、色はアイコンで見分ける。
- **蘭引の絵:** 器は上下二段（蓋つきの上の器・胴の張った下の釜）、側管は上の器の下寄りから右下へ1本。大きさや描き方が変わってもこの輪郭を崩さない（アプリアイコンの三段のマークは別物で、形は変えない）。
- **一覧レイアウト:** Androidスマホの縦画面（片手操作）に最適化された2カラム（2列）グリッド。カードの大きさと載せる情報は関心度の4段階（85以上／65〜84／40〜64／39以下）で変え、85以上は琥珀の罫と「特濃」の朱印で目立たせる。保存と元記事はカードから直接押せる。
- **アニメーション:** Framer Motionを使用し、①カテゴリタブの下線の `layoutId` スライド遷移、②記事カードのスタガー（順次）出現、③カードタップ時の記事詳細ボトムシート/モーダルの滑らかな展開アニメーションを実装する。
- **下部ナビ:** 画面下部に固定し、「蒸留（今日の一滴を開く）」「一覧（フィードとフォローを上部で切り替え）」「調律（AI嗜好チューニング・チャット入力UI）」「書庫（あとで・保存）」「設定」を切り替える。画面の切り替えはタップで行い、一覧の横スワイプはフィードのカテゴリ（フォローではサイト、書庫ではあとで・保存）の切り替えに使う。記事の未読バッジは付けない。
- **設定:** 下部ナビの「設定」から、APIキーの入力・接続テスト・モデル選択、スプレッドシート連携と自動更新の状況確認、通知（欲しい端末だけ・朝／昼／夜／フォローの新着／まとめを選択）、データ件数・ログの確認ができる。
- **挿絵の差し替え:** `public/art/` に決まった名前の画像を置いてビルドすると自作の SVG と入れ替わる（`src/lib/art.ts`、頼み方は `docs/gemini-image-prompts.md`）。画像が無くても必ず SVG で表示できるようにする。

## 4. 開発ルール・検証手順
- `GEMINI_API_KEY` 未設定でもダミーの `/data/articles.sample.json` で即座にUI確認ができること。
- 認証画面、RDBMS、外部クラウドストレージへの依存は追加しないこと。スプレッドシート同期は任意の書き出しで、アプリはこれを読まず、未設定・失敗でも動作を変えない。
- 実装変更後は `npm run build` または型チェックと `npm test` を通し、ビルドエラーがないことを確認すること。

- **版の名前と番号:** 大きな更新だけ名前を付け替え（現在は「琥珀」2.0.x、それより前は「無印」1.x）、小さな修正は番号だけを上げる。`src/lib/release.ts`・`package.json`・`package-lock.json`・README の表をそろえる。ホーム画面のアプリ名は「Ranbiki」のまま変えない。

## 5. リポジトリ運用（開発は Private、公開は結果だけ）
- **開発用:** `a211chan/ranbiki-private`（Private）。イシュー・ブランチ・PR・CI・レビューはすべてこちらで行う。
- **公開用:** `a211chan/ranbiki`（Public）。**ここで開発のブランチやPRを作らない。** 検討の経緯（PR の議論・途中のコミット・セッションのURL）は公開しない。
- **反映の手順:** Private の PR を main にマージしたら、Private のクローンの main で `scripts/publish_public.sh "<見出し>"` を実行する（先に `DRY_RUN=1` で差分を確認できる）。Public に `publish/<日時>` ブランチと、1コミット・説明1行の PR ができるので、CI が通ったら Squash and merge してブランチを消す。
- **Public のコミット:** 作者は `a211chan <156017917+a211chan@users.noreply.github.com>`。メッセージは見出し1行（必要なら短い補足）だけで、検討メモ・セッションのURL・Co-Authored-By などは入れない（スクリプトがこの形で作る）。PR の説明文に自動で付く「Generated by Claude Code」の1行は残してよい（セッションのURLは含まない）。
- **2つのリポジトリのファイルは常に同じにする。** Public だけに変更を入れない。個人のデータ（`data/` の Git管理外ファイル・`.env*`）はどちらにもコミットしない（スクリプトも検出したら止まる）。
