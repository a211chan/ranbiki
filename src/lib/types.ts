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
  category: Category;
  summary: string;
  score: number;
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
}

export interface TuneResponse {
  reply: string;
  preferences: string;
  offline: boolean;
  /** 関心に合う記事が候補に少ないときの購読フィードの提案 */
  suggestions?: FeedSuggestion[];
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

/** 端末ごとの通知の設定（data/push_subscriptions.json） */
export interface NotifyPrefs {
  /** 朝・昼・夜の自動更新が終わったとき */
  morning: boolean;
  noon: boolean;
  evening: boolean;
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
  };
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
