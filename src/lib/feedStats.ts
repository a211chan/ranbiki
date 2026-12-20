import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data";

/**
 * 購読フィードごとの投稿数と関心度（scripts/feed_stats.py が取得のたびに書く data/feed_stats.json）。
 * 「関心度が高いのに投稿が少ない」フィードを、外部AI（Hermes Agent など）が代わり・追加のフィードを探す材料にする
 */
const FILE = path.join(DATA_DIR, "feed_stats.json");

export interface FeedStatsSummary {
  /** 集計期間（window_days 日）の投稿数 */
  posts: number;
  last_post: string | null;
  /** AIの関心度（0〜100）の平均。採点した記事が無ければ null */
  avg_ai_score: number | null;
  /** フィード画面に出た数・開いた数・保存した数 */
  shown: number;
  opened: number;
  saved: number;
  /** フィードに出た記事のうち、開いたか保存した割合 */
  engagement_rate: number;
  /** 平均関心度に、開いた・保存した割合の上乗せ（最大+20）を足したもの */
  interest: number | null;
  /** 関心度が高い（thresholds.high_interest 以上）のに投稿が少ない（thresholds.low_posts 件以下） */
  low_posts_high_interest: boolean;
}

export interface FeedStatsFile {
  generated_at: string | null;
  window_days: number;
  thresholds: { low_posts: number; high_interest: number };
  /** フィードURL → 集計の開始日時と集計結果 */
  feeds: Record<string, { since: string; summary?: FeedStatsSummary }>;
}

const EMPTY: FeedStatsFile = { generated_at: null, window_days: 30, thresholds: { low_posts: 4, high_interest: 70 }, feeds: {} };

export async function readFeedStats(): Promise<FeedStatsFile> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8")) as Partial<FeedStatsFile>;
    if (!raw || typeof raw.feeds !== "object" || raw.feeds === null) return EMPTY;
    return {
      generated_at: raw.generated_at ?? null,
      window_days: Number(raw.window_days) || EMPTY.window_days,
      thresholds: { ...EMPTY.thresholds, ...raw.thresholds },
      feeds: raw.feeds,
    };
  } catch {
    return EMPTY;
  }
}
