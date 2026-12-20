import { connection } from "next/server";
import { authenticateAgent } from "@/lib/agentAuth";
import { readFeedStats } from "@/lib/feedStats";
import { listFeedEntries } from "@/lib/feeds";

/**
 * エージェント向け: 購読中のフィードごとの投稿数と関心度（読み取り専用）。要 Authorization: Bearer。
 * candidates は「関心度が高いのに投稿が少ない」フィード。これを手がかりに代わり・追加のフィードを探して提案する
 */
export async function GET(req: Request) {
  await connection();
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  const [stats, { entries }] = await Promise.all([readFeedStats(), listFeedEntries()]);
  const feeds = entries.map((e) => {
    const s = stats.feeds[e.url];
    return {
      url: e.url,
      name: e.name ?? new URL(e.url).hostname,
      since: s?.since ?? null,
      ...(s?.summary ?? { posts: null, interest: null, low_posts_high_interest: false }),
    };
  });
  return Response.json(
    {
      generated_at: stats.generated_at,
      window_days: stats.window_days,
      thresholds: stats.thresholds,
      candidates: feeds.filter((f) => f.low_posts_high_interest).map((f) => f.url),
      feeds,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
