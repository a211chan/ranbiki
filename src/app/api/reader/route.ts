import { connection } from "next/server";
import { readReaderItems } from "@/lib/data";
import { listWatchSites } from "@/lib/watchlist";

/** RSSリーダー画面用: フォロー中のサイトの記事（新しい順）。登録解除したサイトの記事は即座に外す */
export async function GET() {
  await connection();
  const [items, sites] = await Promise.all([readReaderItems(), listWatchSites()]);
  const feeds = new Set(sites.map((s) => s.feed));
  return Response.json(
    { items: items.filter((a) => a.feed && feeds.has(a.feed)) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
