import { connection } from "next/server";
import { sanitizeCategory } from "@/lib/categories";
import { addCategory } from "@/lib/categoryStore";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import { WatchlistError, addWatchSite, listWatchSites, removeWatchSite, setWatchSiteNotify } from "@/lib/watchlist";

export async function GET() {
  await connection();
  return Response.json({ sites: await listWatchSites() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * { url, name?, category? } — サイトURLかフィードURLを受け取り、フィードを見つけて登録する。
 * category はチューニングの提案で、まだ無いカテゴリ。登録できたら一緒に作る
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { url?: unknown; name?: unknown; category?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const name = typeof body?.name === "string" ? body.name : "";
  if (!url || url.length > 2000) {
    return Response.json({ error: "URLを入力してください" }, { status: 400 });
  }
  try {
    const found = await discoverFeed(url);
    const sites = await addWatchSite({ name: name || found.title, feed: found.feed, site: found.site });
    const category = sanitizeCategory(body?.category);
    const categoryAdded = category ? await addCategory(category) : false;
    return Response.json({ sites, added: sites.find((s) => s.feed === found.feed), categoryAdded });
  } catch (e) {
    if (e instanceof DiscoveryError || e instanceof WatchlistError) {
      return Response.json({ error: e.message }, { status: 422 });
    }
    console.error("[watchlist]", e);
    return Response.json({ error: "サイトを確認できませんでした" }, { status: 502 });
  }
}

/** { id } */
export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string") return Response.json({ error: "id is required" }, { status: 400 });
  return Response.json({ sites: await removeWatchSite(body.id) });
}

/** { id, notify } — 新着の通知をサイトごとに切り替える */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; notify?: unknown } | null;
  if (typeof body?.id !== "string" || typeof body.notify !== "boolean") {
    return Response.json({ error: "id and notify are required" }, { status: 400 });
  }
  try {
    return Response.json({ sites: await setWatchSiteNotify(body.id, body.notify) });
  } catch (e) {
    if (e instanceof WatchlistError) return Response.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
