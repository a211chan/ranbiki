import { connection } from "next/server";
import { sanitizeCategory } from "@/lib/categories";
import { addCategory } from "@/lib/categoryStore";
import { readArticles } from "@/lib/data";
import { readFeedStats } from "@/lib/feedStats";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import { FeedsError, MAX_FEEDS, addFeed, listFeedEntries, removeFeed } from "@/lib/feeds";
import type { FeedEntry, FeedsResponse } from "@/lib/types";
import { listWatchSites } from "@/lib/watchlist";

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function feedsResponse(): Promise<FeedsResponse> {
  const [{ entries, usingSample }, { articles }, stats] = await Promise.all([
    listFeedEntries(),
    readArticles(),
    readFeedStats(),
  ]);
  const counts = new Map<string, { n: number; source: string }>();
  for (const a of articles) {
    if (!a.feed) continue;
    const c = counts.get(a.feed) ?? { n: 0, source: a.source };
    c.n += 1;
    counts.set(a.feed, c);
  }
  return {
    entries: entries.map(
      (e): FeedEntry => ({
        url: e.url,
        name: e.name || counts.get(e.url)?.source || hostname(e.url),
        host: hostname(e.url),
        origin: e.origin,
        candidates: counts.get(e.url)?.n ?? 0,
        ...(stats.feeds[e.url]?.summary && {
          stats: {
            posts: stats.feeds[e.url].summary!.posts,
            interest: stats.feeds[e.url].summary!.interest,
            lowPostsHighInterest: stats.feeds[e.url].summary!.low_posts_high_interest,
          },
        }),
      }),
    ),
    max: MAX_FEEDS,
    usingSample,
  };
}

export async function GET() {
  await connection();
  return Response.json(await feedsResponse(), { headers: { "Cache-Control": "no-store" } });
}

/**
 * { url, name?, category?, origin? } — サイトURLかフィードURLを受け取り、フィードを確かめてから購読フィードに加える。
 * category はチューニングの提案で、まだ無いカテゴリ。フィードを追加できたら一緒に作る。
 * origin は "manual"（一覧シートから手で追加）か、省略で "tune"（チューニングの提案カード）
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as
    | { url?: unknown; name?: unknown; category?: unknown; origin?: unknown }
    | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const name = typeof body?.name === "string" ? body.name : "";
  const origin = body?.origin === "manual" ? "manual" : "tune";
  if (!url || url.length > 2000) {
    return Response.json({ error: "URLを指定してください" }, { status: 400 });
  }
  try {
    const found = await discoverFeed(url);
    if ((await listWatchSites()).some((s) => s.feed === found.feed)) {
      throw new FeedsError("このサイトはフォロー中です（フォロー画面に全件出ています）");
    }
    const feeds = await addFeed(found.feed, name || found.title, origin);
    const category = sanitizeCategory(body?.category);
    const categoryAdded = category ? await addCategory(category) : false;
    return Response.json({
      feeds,
      ...(await feedsResponse()),
      added: { feed: found.feed, title: found.title },
      categoryAdded,
    });
  } catch (e) {
    if (e instanceof DiscoveryError || e instanceof FeedsError) {
      return Response.json({ error: e.message }, { status: 422 });
    }
    console.error("[feeds]", e);
    return Response.json({ error: "フィードを確認できませんでした" }, { status: 502 });
  }
}

/** { url } — 購読フィードから外す（URLの行と、アプリが書いた直前のコメント行を消す） */
export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url || url.length > 2000) {
    return Response.json({ error: "URLを指定してください" }, { status: 400 });
  }
  try {
    await removeFeed(url);
    return Response.json(await feedsResponse());
  } catch (e) {
    if (e instanceof FeedsError) return Response.json({ error: e.message }, { status: 404 });
    console.error("[feeds]", e);
    return Response.json({ error: "削除できませんでした" }, { status: 500 });
  }
}
