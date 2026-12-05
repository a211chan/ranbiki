import { connection } from "next/server";
import { sanitizeCategory } from "@/lib/categories";
import { addCategory } from "@/lib/categoryStore";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import { FeedsError, addFeed, listFeeds } from "@/lib/feeds";
import { listWatchSites } from "@/lib/watchlist";

export async function GET() {
  await connection();
  return Response.json({ feeds: await listFeeds() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * { url, name?, category? } — サイトURLかフィードURLを受け取り、フィードを確かめてから購読フィードに加える。
 * category はチューニングの提案で、まだ無いカテゴリ。フィードを追加できたら一緒に作る
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { url?: unknown; name?: unknown; category?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const name = typeof body?.name === "string" ? body.name : "";
  if (!url || url.length > 2000) {
    return Response.json({ error: "URLを指定してください" }, { status: 400 });
  }
  try {
    const found = await discoverFeed(url);
    if ((await listWatchSites()).some((s) => s.feed === found.feed)) {
      throw new FeedsError("このサイトはフォロー中です（フォロー画面に全件出ています）");
    }
    const feeds = await addFeed(found.feed, name || found.title);
    const category = sanitizeCategory(body?.category);
    const categoryAdded = category ? await addCategory(category) : false;
    return Response.json({ feeds, added: { feed: found.feed, title: found.title }, categoryAdded });
  } catch (e) {
    if (e instanceof DiscoveryError || e instanceof FeedsError) {
      return Response.json({ error: e.message }, { status: 422 });
    }
    console.error("[feeds]", e);
    return Response.json({ error: "フィードを確認できませんでした" }, { status: 502 });
  }
}
