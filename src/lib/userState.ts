import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { buildImpressions, classify, pickReaderResurfacing, pickResurfacing } from "./attention";
import { DATA_DIR, normalizeArticle, readArticles, readReaderItems } from "./data";
import type {
  Article,
  EngagementEvent,
  EngagementType,
  Impression,
  LaterArticle,
  SavedArticle,
  UnreadClass,
  UserStateAction,
  UserStateResponse,
  ViewSession,
} from "./types";
import { listWatchSites } from "./watchlist";

const STATE_FILE = path.join(DATA_DIR, "user_state.json");
/** 既読IDの保持上限。古い順に捨てる（記事は最大80件なので十分な余裕） */
const MAX_READ = 2000;
/** 行動ログの保持上限（件数・日数）。スコア計算は scripts/fetch_news.py が行う */
const MAX_EVENTS = 1000;
const EVENT_TTL_DAYS = 90;
/** 閲覧記録の保持上限（件数・日数） */
const MAX_SESSIONS = 400;
const SESSION_TTL_DAYS = 90;
const EXPOSURE_FILE = path.join(DATA_DIR, "exposure.json");

interface StoredState {
  /** あとで読む。開く・既読にすると自動で外れる */
  later: LaterArticle[];
  /** 記事ID → 既読にした日時 */
  read: Record<string, string>;
  saved: SavedArticle[];
  /** スコア補正に使う行動ログ。同じ記事・同じ種類は1回だけ数える */
  events: EngagementEvent[];
  /** 閲覧記録（アプリを開いてから離れるまで） */
  sessions: ViewSession[];
  /** sessions から算出した記事ごとの表示実績（scripts/behavior.py が読む） */
  impressions: Record<string, Impression>;
}

function addEvent(state: StoredState, type: EngagementType, article: Article | undefined, at: string) {
  if (!article) return;
  if (state.events.some((e) => e.id === article.id && e.type === type)) return;
  state.events.push({
    type,
    id: article.id,
    category: article.category,
    source: article.source,
    title: article.title,
    at,
  });
}

function removeEvent(state: StoredState, type: EngagementType, id: string) {
  state.events = state.events.filter((e) => !(e.id === id && e.type === type));
}

async function findArticle(id: string): Promise<Article | undefined> {
  return (
    (await readArticles()).articles.find((a) => a.id === id) ??
    (await readReaderItems()).find((a) => a.id === id)
  );
}

async function load(): Promise<StoredState> {
  try {
    const raw = JSON.parse(await fs.readFile(STATE_FILE, "utf8")) as Partial<StoredState>;
    return {
      read: raw.read && typeof raw.read === "object" ? raw.read : {},
      saved: Array.isArray(raw.saved) ? raw.saved : [],
      later: Array.isArray(raw.later) ? raw.later : [],
      events: Array.isArray(raw.events) ? raw.events : [],
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      impressions: raw.impressions && typeof raw.impressions === "object" ? raw.impressions : {},
    };
  } catch {
    return { read: {}, saved: [], later: [], events: [], sessions: [], impressions: {} };
  }
}

async function save(state: StoredState): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  await fs.rename(tmp, STATE_FILE);
}

async function readDeliveredAt(): Promise<Record<string, string>> {
  try {
    const raw = JSON.parse(await fs.readFile(EXPOSURE_FILE, "utf8")) as Record<string, { seen_at?: string }>;
    return Object.fromEntries(
      Object.entries(raw).flatMap(([id, v]) => (v.seen_at ? [[id, v.seen_at]] : [])),
    );
  } catch {
    return {};
  }
}

async function toResponse(state: StoredState): Promise<UserStateResponse> {
  const [{ articles }, readerItems, deliveredAt, sites] = await Promise.all([
    readArticles(),
    readReaderItems(),
    readDeliveredAt(),
    listWatchSites(),
  ]);
  const watchedFeeds = new Set(sites.map((s) => s.feed));
  const classes: Record<string, UnreadClass> = {};
  const laterIds = new Set(state.later.map((l) => l.id));
  for (const a of [...articles, ...readerItems]) {
    if (laterIds.has(a.id)) continue; // あとで読むに入れた記事は見送り扱いにしない
    const c = classify(a.id in state.read, state.impressions[a.id]);
    if (c) classes[a.id] = c;
  }
  const lastSessionEnd = state.sessions.reduce<string | null>(
    (max, s) => (max === null || s.end > max ? s.end : max),
    null,
  );
  const { missed, resurface } = pickResurfacing(
    articles,
    classes,
    state.impressions,
    deliveredAt,
    lastSessionEnd,
    watchedFeeds,
  );
  const readerResurface = pickReaderResurfacing(
    readerItems.filter((a) => a.feed && watchedFeeds.has(a.feed)),
    classes,
    state.impressions,
    deliveredAt,
    lastSessionEnd,
  );
  return {
    read: Object.keys(state.read),
    saved: [...state.saved].sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
    classes,
    missed,
    resurface,
    later: [...state.later].sort((a, b) => b.laterAt.localeCompare(a.laterAt)),
    readerResurface,
  };
}

// 読み込み→変更→書き込みを直列化して、連続タップでの書き込み競合を防ぐ
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** 閲覧記録の送信には状態を返さない（画面は送信のたびに並び替えない） */
const EMPTY_RESPONSE: UserStateResponse = {
  read: [],
  saved: [],
  classes: {},
  missed: [],
  resurface: [],
  later: [],
  readerResurface: [],
};

/** 読み終えた記事は「あとで読む」から外す */
function dropLater(state: StoredState, ids: Iterable<string>) {
  const done = new Set(ids);
  state.later = state.later.filter((l) => !done.has(l.id));
}

export async function getUserState(): Promise<UserStateResponse> {
  return toResponse(await load());
}

export function applyUserAction(input: UserStateAction): Promise<UserStateResponse> {
  return serialize(async () => {
    const state = await load();
    const now = new Date().toISOString();

    switch (input.action) {
      case "read":
        state.read[input.id] = now;
        addEvent(state, "open", await findArticle(input.id), now);
        dropLater(state, [input.id]);
        break;
      case "click": {
        const article =
          (await findArticle(input.id)) ?? state.saved.find((s) => s.id === input.id);
        addEvent(state, "click", article, now);
        break;
      }
      case "later": {
        const article = normalizeArticle(input.article);
        if (!article) throw new Error("invalid article");
        state.later = state.later.filter((l) => l.id !== article.id);
        state.later.push({ ...article, laterAt: now });
        // あとで読むは「興味はあるが今は読めない」合図。開いた後に入れたら、もう一度読む対象に戻す
        delete state.read[article.id];
        addEvent(state, "later", article, now);
        break;
      }
      case "unlater":
        state.later = state.later.filter((l) => l.id !== input.id);
        removeEvent(state, "later", input.id);
        break;
      case "save": {
        const article = normalizeArticle(input.article);
        if (!article) throw new Error("invalid article");
        state.saved = state.saved.filter((s) => s.id !== article.id);
        state.saved.push({ ...article, savedAt: now });
        addEvent(state, "save", article, now);
        break;
      }
      case "unsave":
        state.saved = state.saved.filter((s) => s.id !== input.id);
        removeEvent(state, "save", input.id);
        break;
      case "session": {
        // クライアントは同じ閲覧の累積値を何度か送ってくるので、id で上書きする
        const s: ViewSession = { ...input.session, end: now };
        const i = state.sessions.findIndex((x) => x.id === s.id);
        if (i >= 0) state.sessions[i] = { ...s, start: state.sessions[i].start };
        else state.sessions.push(s);
        const sessionCutoff = new Date(Date.now() - SESSION_TTL_DAYS * 86_400_000).toISOString();
        state.sessions = state.sessions.filter((x) => x.end >= sessionCutoff).slice(-MAX_SESSIONS);
        const [{ articles }, readerItems] = await Promise.all([readArticles(), readReaderItems()]);
        state.impressions = buildImpressions(
          state.sessions,
          state.impressions,
          new Map([...articles, ...readerItems].map((a) => [a.id, a])),
        );
        break;
      }
    }

    const readIds = Object.keys(state.read);
    if (readIds.length > MAX_READ) {
      readIds
        .sort((a, b) => state.read[a].localeCompare(state.read[b]))
        .slice(0, readIds.length - MAX_READ)
        .forEach((id) => delete state.read[id]);
    }

    const cutoff = new Date(Date.now() - EVENT_TTL_DAYS * 86_400_000).toISOString();
    state.events = state.events.filter((e) => e.at >= cutoff).slice(-MAX_EVENTS);

    await save(state);
    return input.action === "session" ? EMPTY_RESPONSE : toResponse(state);
  });
}

/**
 * 直近の行動（開いた・リンクを開いた・保存・あとで読む）を新しい順に返す。
 * 外部AIが嗜好プロファイルの改善案を考える材料（記事のタイトル・配信元・カテゴリだけ。URLや閲覧時刻の細部は出さない）
 */
export async function recentEngagement(days = 14, limit = 80): Promise<
  { type: EngagementType; title: string; source: string; category: string; date: string }[]
> {
  const state = await load();
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  return state.events
    .filter((e) => e.at >= cutoff)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map((e) => ({ type: e.type, title: e.title, source: e.source, category: e.category, date: e.at.slice(0, 10) }));
}
