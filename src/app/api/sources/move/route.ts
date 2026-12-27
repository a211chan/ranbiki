import { FeedsError } from "@/lib/feeds";
import { moveSource } from "@/lib/moveSource";
import { WatchlistError } from "@/lib/watchlist";

/** { feed, to: "feed" | "follow" } — 登録済みの配信元を、購読フィードとフォローの間で移す */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { feed?: unknown; to?: unknown } | null;
  const feed = typeof body?.feed === "string" ? body.feed.trim() : "";
  const to = body?.to;
  if (!feed || feed.length > 2000 || (to !== "feed" && to !== "follow")) {
    return Response.json({ error: "feed と to を指定してください" }, { status: 400 });
  }
  try {
    return Response.json({ ...(await moveSource(feed, to)), to });
  } catch (e) {
    if (e instanceof FeedsError || e instanceof WatchlistError) {
      return Response.json({ error: e.message }, { status: 422 });
    }
    console.error("[sources/move]", e);
    return Response.json({ error: "移動できませんでした" }, { status: 500 });
  }
}
