/** カテゴリID（data/categories.json の id。チューニングで嗜好に合わせて変わる） */
export type Category = string;

/** フィードのカテゴリ定義。並び順が優先順位とタブの並びで、最後は受け皿 */
export interface CategoryDef {
  id: string;
  label: string;
  /** src/lib/categories.ts の CATEGORY_ICONS のキー */
  icon: string;
  /** src/lib/categories.ts の CATEGORY_COLORS のキー */
  color: string;
  /** AIが分類に使う説明 */
  guide: string;
}

export interface Article {
  id: string;
  title: string;
  url: string;
  source: string;
  published: string;
  /** 初めて取得した時刻。鮮度は公開日時とこれの古い方から数える */
  first_seen?: string;
  category: Category;
  summary: string;
  /** 注目ポイント（30〜40字）。追加前に要約した記事には無い（表示は src/lib/interest.ts の articleHook で補う） */
  hook?: string;
  score: number;
  /** 並び順に使う値（score × 鮮度。古い記事ほど小さい） */
  rank?: number;
  reason?: string;
  /** Gemini が付けた関心度（行動補正前） */
  ai_score?: number;
  /** 行動履歴による補正値（score = ai_score + boost） */
  boost?: number;
  boost_reason?: string;
  /** 取得元フィードのURL */
  feed?: string;
  /** フォロー中のサイトの記事か */
  watched?: boolean;
}

export interface ArticlesFile {
  generated_at: string | null;
  is_dummy?: boolean;
  articles: Article[];
  /** GET /api/articles が添える、いまのカテゴリ定義 */
  categories?: CategoryDef[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** 新着を必ずチェックしたいサイト（data/watchlist.json） */
export interface WatchSite {
  id: string;
  name: string;
  feed: string;
  site: string;
  added_at: string;
  /** 新着の通知から外したサイトだけ false（省略時は通知する） */
  notify?: boolean;
}

export type EngagementType = "open" | "click" | "save" | "later";

export interface EngagementEvent {
  type: EngagementType;
  id: string;
  category: Category;
  source: string;
  title: string;
  at: string;
}

/** 保存時点の記事スナップショット（articles.json から消えても読めるように丸ごと持つ） */
/** 「あとで読む」に入れた記事（開くか既読にすると外れる） */
export interface LaterArticle extends Article {
  laterAt: string;
}

export interface SavedArticle extends Article {
  savedAt: string;
}

/** /api/state のレスポンス */
/** 未読の内訳。new=まだ画面に映っていない / postponed=保留 / skipped=見送り */
export type UnreadClass = "new" | "postponed" | "skipped";

/** 1回の閲覧（アプリを開いてから離れるまで）の記録 */
export interface ViewSession {
  id: string;
  start: string;
  end: string;
  /** 画面に出ていた時間 */
  durationMs: number;
  /** 画面に1秒以上・半分以上映った記事 */
  seen: string[];
  /** 開いた記事 */
  opened: string[];
  /** 「もう一度どう？」として出し直して映った記事 */
  resurfaced: string[];
  /** 流し見（短時間に大量のカードが映った） */
  skim: boolean;
}

/** 記事ごとの表示実績（セッション記録から算出。scripts/behavior.py も参照する） */
export interface Impression {
  first: string;
  last: string;
  /** 落ち着いた閲覧で映って開かなかった回数 */
  calm: number;
  /** 忙しい閲覧で映って開かなかった回数 */
  busy: number;
  resurfaced: boolean;
  category: Category;
  source: string;
  title: string;
}

export interface UserStateResponse {
  read: string[];
  saved: SavedArticle[];
  /** 現在の記事のうち未読のものの内訳 */
  classes: Record<string, UnreadClass>;
  /** 上部に出し直す「見逃していた記事」 */
  missed: string[];
  /** 上部に出し直す「もう一度どう？」 */
  resurface: string[];
  /** あとで読む（新しく入れた順） */
  later: LaterArticle[];
  /** フォロー画面の上部に出す「読みそびれたかも」（映らなかった／忙しいときに映っただけの記事） */
  readerResurface: string[];
}

export type UserStateAction =
  | { action: "read"; id: string }
  | { action: "later"; article: Article }
  | { action: "unlater"; id: string }
  | { action: "click"; id: string }
  | { action: "save"; article: Article }
  | { action: "unsave"; id: string }
  | { action: "session"; session: Omit<ViewSession, "end"> };

export interface FetchStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  /** 0: 成功 / 1: 失敗（APIキー未設定など） / 3: 別の取得処理が実行中 */
  exitCode: number | null;
  /** 最新のログ1行 */
  message: string;
  log: string[];
  /** articles.json の生成時刻（GET /api/fetch のみ。自動更新を画面に反映するのに使う） */
  articlesGeneratedAt?: string | null;
}

/** 配信元の置き場所。feed は購読フィード（AIが選別）、follow はフォロー（全件） */
export type SourceKind = "feed" | "follow";

/** 購読フィードの追加元。file は feeds.txt に手で書いた行（ひな形の行を含む） */
export type FeedOrigin = "tune" | "manual" | "agent" | "file";

/** 購読フィード一覧（GET /api/feeds）の1件 */
export interface FeedEntry {
  url: string;
  /** 表示名（追加時のコメント → 取得済み記事の配信元名 → ドメインの順） */
  name: string;
  host: string;
  origin: FeedOrigin;
  /** いまのフィード画面（articles.json）に出ている、このフィードの記事数 */
  candidates: number;
  /** 直近30日の投稿数と関心度（data/feed_stats.json。まだ集計していなければ無い） */
  stats?: { posts: number; interest: number | null; lowPostsHighInterest: boolean };
}

export interface FeedsResponse {
  entries: FeedEntry[];
  max: number;
  /** feeds.txt が無く、ひな形を表示している */
  usingSample: boolean;
}

/** 外部AIからの提案の出どころ。import は本人が貼り付けた返答、agent はトークン付きAPI（agent はトークンの名前） */
export type ProposalOrigin = { kind: "import" } | { kind: "agent"; agent: string };

type ProposalStatus = "pending" | "accepted" | "rejected" | "expired";

/** 外部AIが提案した購読フィード（data/feed_proposals.json）。アプリで承認するまで追加しない */
export interface FeedProposal {
  /** 古い記録には無い（無ければフィードの提案） */
  type?: "feed";
  id: string;
  /** 提案されたURL（サイトかフィード） */
  url: string;
  /** 受付時に確かめたフィードのURL */
  feed: string;
  name: string;
  reason: string;
  /** 受付時の最新記事タイトル（最大3件。承認の判断材料） */
  latest: string[];
  /** きっかけになった購読中のフィード（投稿が少ないフィードの代わり・追加として提案されたとき） */
  related?: { feed: string; name: string; kind: "alternative" | "additional" };
  /** 代わりとして承認したとき、きっかけのフィードの購読をやめたか */
  removed_related?: boolean;
  origin: ProposalOrigin;
  status: ProposalStatus;
  /** 承認したときの追加先 */
  decided_to?: "feed" | "follow";
  error?: string;
  created_at: string;
  decided_at?: string;
}

/**
 * 外部AIが提案した嗜好プロファイルの改善案（全文）。承認したときだけ preferences.md を置き換える
 */
export interface PreferencesProposal {
  type: "preferences";
  id: string;
  /** 提案されたプロファイル全文 */
  text: string;
  /** 受付時点のプロファイル（提案のあとで変わったかを見分ける） */
  base: string;
  reason: string;
  origin: ProposalOrigin;
  status: ProposalStatus;
  /** 反映する直前のプロファイル（「元に戻す」に使う） */
  previous?: string;
  /** 反映した本文（承認時に手直ししたらその内容） */
  applied?: string;
  /** 反映を取り消した */
  reverted?: boolean;
  created_at: string;
  decided_at?: string;
}

export type Proposal = FeedProposal | PreferencesProposal;

export const isFeedProposal = (p: Proposal): p is FeedProposal => p.type !== "preferences";

/** チューニングでAIが提案した購読フィード（サーバーで実在を確かめたものだけ） */
export interface FeedSuggestion {
  /** 確かめたフィードのURL */
  feed: string;
  name: string;
  reason: string;
  /** 記事が振り分けられるカテゴリ */
  category?: CategoryDef;
  /** category がまだ無く、このフィードを追加したときに作る */
  categoryIsNew?: boolean;
  /** 画面で追加した結果（会話を保存して開き直しても、追加済みと分かるように残す） */
  added?: { to: "feed" | "follow"; categoryAdded: boolean };
}

/** AIが挙げたが、カードにしなかった提案と、その理由 */
export interface RejectedSuggestion {
  name: string;
  /** AIが挙げたURL（確かめられなかったので、そのまま） */
  url: string;
  /** 画面に出す短い理由 */
  reason: string;
}

export interface TuneResponse {
  reply: string;
  preferences: string;
  offline: boolean;
  /** 関心に合う記事が候補に少ないときの購読フィードの提案 */
  suggestions?: FeedSuggestion[];
  /** AIが挙げたが、フィードを確認できなかった・購読済みだった提案 */
  rejected?: RejectedSuggestion[];
  /** カテゴリを変えたとき（表示名） */
  categoryChange?: { added: string[]; removed: string[]; renamed: string[] };
}

/** 自動更新の1回分（朝・昼・夜） */
export interface ScheduleSlot {
  name: "morning" | "noon" | "evening";
  /** HH:MM（Mac mini のローカル時刻） */
  time: string;
  reason: string;
}

export interface ScheduleRun {
  at: string;
  finished_at?: string;
  result: "ok" | "error" | "busy" | "skipped";
  exit_code?: number;
  note?: string;
  /** 今回はじめて出た記事の数 */
  new?: number;
}

/** 1日1本、起動時に見せる記事（data/distill_state.json） */
export interface DistillDrop {
  /** 抽選した日（Mac mini のローカル日付） */
  date: string;
  /** 抽選したときの更新（手動で引いたときは null） */
  slot: ScheduleSlot["name"] | null;
  drawnAt: string | null;
  article: Article;
}

/** スプレッドシート同期の直近の結果（data/sync_state.json の last_run） */
export interface SheetSyncRun {
  at: string;
  result: "ok" | "error";
  /** 追記した件数 */
  sent: number;
  message: string;
}

/** 端末ごとの通知の設定（data/push_subscriptions.json） */
export interface NotifyPrefs {
  /** 朝・昼・夜の自動更新が終わったとき */
  morning: boolean;
  noon: boolean;
  evening: boolean;
  /** フォロー中のサイトに新着があったとき（自動更新のたび。新着が無ければ送らない） */
  follow: boolean;
  /** 1日1回の「今日のまとめ」 */
  digest: boolean;
  /** まとめを送る時刻（HH:MM、Mac mini のローカル時刻・15分単位） */
  digestTime: string;
}

/** /api/push のレスポンス */
export interface PushStatus {
  /** VAPID 公開鍵（base64url） */
  publicKey: string;
  /** 通知を受け取る端末の数 */
  devices: number;
  /** 問い合わせた端末の設定（未登録なら null） */
  prefs: NotifyPrefs | null;
}

/** /api/settings のレスポンス。APIキーそのものは決して含めない */
export interface SettingsStatus {
  /** サーバーで集計した時刻 */
  checkedAt: string;
  gemini: {
    configured: boolean;
    model: string;
    /** 設定ファイルに書き込めるか（アプリから設定できるか） */
    editable: boolean;
  };
  schedule: {
    /** launchd の自動更新が登録されているか（null は確認できない環境） */
    agentLoaded: boolean | null;
    slots: ScheduleSlot[];
    plannedBy: "ai" | "stats" | "default" | null;
    plannedAt: string | null;
    summary: string;
    sessionsUsed: number;
    today: Partial<Record<ScheduleSlot["name"], ScheduleRun>>;
    next: { name: ScheduleSlot["name"]; at: string } | null;
  };
  data: {
    articles: number;
    isDummy: boolean;
    generatedAt: string | null;
    readerItems: number;
    follows: number;
    feeds: number;
    preferencesChars: number;
    sessions: number;
    /** スプレッドシート同期の直近の結果（使っていなければ null） */
    sheetSync: SheetSyncRun | null;
  };
  /** スプレッドシート連携の設定と、これまでに送った件数 */
  sheet: { configured: boolean; time: string; total: number; tabs: string[] };
  /** 今日の「蒸留の一滴」を引いた時刻（まだなら null） */
  distilledAt: string | null;
  fetch: FetchStatus;
  /** 取得ログの末尾（launchd の自動更新分を含む） */
  fetchLog: string[];
  app: {
    commit: string | null;
    builtAt: string | null;
    startedAt: string;
    node: string;
  };
}

export interface GeminiTestResult {
  ok: boolean;
  message: string;
  /** generateContent が使えるモデル */
  models?: string[];
  latencyMs?: number;
}
