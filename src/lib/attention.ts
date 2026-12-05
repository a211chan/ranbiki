/**
 * 未読の「理由」を推定する。
 *
 * - 見逃し（new）  : 一度も画面に映っていない
 * - 保留（postponed）: 映ったが、忙しそうな閲覧中だった／落ち着いた閲覧で1回映っただけ
 * - 見送り（skipped）: 落ち着いた閲覧で2回以上映ったのに開かなかった、
 *                     または「もう一度どう？」で出し直しても開かなかった
 *
 * 閲覧（セッション）が「忙しそう」かどうかは、滞在時間・流し見の速さ・開いた数から判定する。
 * ここは純粋関数だけにして、保存は userState.ts、スコア計算は scripts/behavior.py が担う。
 */
import type { Article, Category, Impression, UnreadClass, ViewSession } from "./types";

/** これより短い閲覧は「忙しい」とみなす */
export const BUSY_DURATION_MS = 60_000;
/** 10件以上見て1件も開かなかった閲覧も「忙しい（流し見）」とみなす */
const BUSY_MIN_SEEN_WITHOUT_OPEN = 10;
/** 落ち着いた閲覧でこの回数映って開かなければ見送り */
const SKIP_AFTER_CALM_VIEWS = 2;

export function isBusySession(s: ViewSession): boolean {
  return (
    s.durationMs < BUSY_DURATION_MS ||
    s.skim ||
    (s.seen.length >= BUSY_MIN_SEEN_WITHOUT_OPEN && s.opened.length === 0)
  );
}

interface ArticleMeta {
  category: Category;
  source: string;
  title: string;
}

/** セッション記録から記事ごとの表示実績を作り直す（古い表示実績のメタ情報は引き継ぐ） */
export function buildImpressions(
  sessions: ViewSession[],
  previous: Record<string, Impression>,
  articles: Map<string, ArticleMeta>,
): Record<string, Impression> {
  const out: Record<string, Impression> = {};
  for (const s of [...sessions].sort((a, b) => a.start.localeCompare(b.start))) {
    const busy = isBusySession(s);
    const opened = new Set(s.opened);
    const resurfaced = new Set(s.resurfaced);
    for (const id of new Set(s.seen)) {
      const meta = articles.get(id) ?? previous[id];
      if (!meta) continue;
      const imp = (out[id] ??= {
        first: s.start,
        last: s.end,
        calm: 0,
        busy: 0,
        resurfaced: false,
        category: meta.category,
        source: meta.source,
        title: meta.title,
      });
      imp.last = s.end > imp.last ? s.end : imp.last;
      if (opened.has(id)) continue;
      if (busy) imp.busy += 1;
      else {
        imp.calm += 1;
        if (resurfaced.has(id)) imp.resurfaced = true;
      }
    }
  }
  return out;
}

export function classify(read: boolean, imp: Impression | undefined): UnreadClass | null {
  if (read) return null;
  if (!imp) return "new";
  if (imp.resurfaced || imp.calm >= SKIP_AFTER_CALM_VIEWS) return "skipped";
  return "postponed";
}

const MISSED_MIN_SCORE = 75;
const SECTION_LIMIT = 3;

/**
 * 上部に出し直す記事を選ぶ。
 * - missed   : 前回までの閲覧中に配信済みだったのに一度も映らなかった、関心度の高い記事
 *              （フォロー中のサイトの記事は pickReaderResurfacing で扱う）
 * - resurface: 保留のうち、まだ「もう一度どう？」で出し直していない関心度の高い記事
 */
export function pickResurfacing(
  articles: Article[],
  classes: Record<string, UnreadClass>,
  impressions: Record<string, Impression>,
  deliveredAt: Record<string, string>,
  lastSessionEnd: string | null,
  watchedFeeds: Set<string>,
): { missed: string[]; resurface: string[] } {
  const byScore = [...articles].sort((a, b) => b.score - a.score);
  const isWatched = (a: Article) => (a.feed ? watchedFeeds.has(a.feed) : !!a.watched);

  const missed = lastSessionEnd
    ? byScore
        .filter(
          (a) =>
            classes[a.id] === "new" &&
            deliveredAt[a.id] !== undefined &&
            deliveredAt[a.id] < lastSessionEnd &&
            a.score >= MISSED_MIN_SCORE &&
            !isWatched(a),
        )
        .slice(0, SECTION_LIMIT)
        .map((a) => a.id)
    : [];

  const resurface = byScore
    .filter((a) => classes[a.id] === "postponed" && !impressions[a.id]?.resurfaced && !isWatched(a))
    .slice(0, SECTION_LIMIT)
    .map((a) => a.id);

  return { missed, resurface };
}

/**
 * フォロー画面の上部に出し直す「読みそびれたかも」。
 * フォロー中のサイトは関心度ではなく新しさで並べるので、新しい順に選ぶ。
 * - 前回までの閲覧中に届いていたのに一度も映らなかった記事
 * - 忙しい閲覧で映っただけ（保留）で、まだ出し直していない記事
 * 落ち着いて眺めて開かなかった記事は「目を通した」とみなし、ここには出さない。
 */
export function pickReaderResurfacing(
  items: Article[],
  classes: Record<string, UnreadClass>,
  impressions: Record<string, Impression>,
  deliveredAt: Record<string, string>,
  lastSessionEnd: string | null,
): string[] {
  return [...items]
    .sort((a, b) => b.published.localeCompare(a.published))
    .filter((a) => {
      const c = classes[a.id];
      const imp = impressions[a.id];
      if (c === "postponed") return !imp?.resurfaced && (imp?.calm ?? 0) === 0;
      return (
        c === "new" &&
        !!lastSessionEnd &&
        deliveredAt[a.id] !== undefined &&
        deliveredAt[a.id] < lastSessionEnd
      );
    })
    .slice(0, SECTION_LIMIT)
    .map((a) => a.id);
}
