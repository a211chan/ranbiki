import { connection } from "next/server";
import { authenticateAgent } from "@/lib/agentAuth";
import { listFeedEntries } from "@/lib/feeds";
import { listWatchSites } from "@/lib/watchlist";

/**
 * エージェント向け: 購読中のフィードとフォロー中のサイト（URLと名前だけ・読み取り専用）。
 * 提案が重ならないように使う。要 Authorization: Bearer
 */
export async function GET(req: Request) {
  await connection();
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  const [{ entries }, sites] = await Promise.all([listFeedEntries(), listWatchSites()]);
  return Response.json(
    {
      feeds: entries.map((e) => ({ url: e.url, name: e.name ?? new URL(e.url).hostname })),
      follows: sites.map((s) => ({ url: s.feed, name: s.name })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
