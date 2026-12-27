import "server-only";
import { readArticles } from "./data";
import { FeedsError, addFeed, listFeedEntries, removeFeed } from "./feeds";
import type { SourceKind } from "./types";
import { WatchlistError, addWatchSite, listWatchSites, removeWatchSite } from "./watchlist";

/**
 * 登録済みの配信元を、購読フィードとフォローの間で移す。
 * 移動先に加えてから移動元を外すので、途中で失敗しても配信元は失われない。
 * すでに両方にあるときは移動元だけを外す。取得済みの配信元なので、フィードの確認（外部への接続）はしない
 */
export async function moveSource(feed: string, to: SourceKind): Promise<{ name: string }> {
  const [{ entries }, sites] = await Promise.all([listFeedEntries(), listWatchSites()]);
  const entry = entries.find((e) => e.url === feed);
  const site = sites.find((s) => s.feed === feed);

  if (to === "follow") {
    if (!entry) throw new FeedsError("このフィードは購読していません");
    if (site) {
      await removeFeed(feed);
      return { name: site.name };
    }
    if (!/^https?:\/\//i.test(feed) || !URL.canParse(feed)) throw new WatchlistError("URLの形式が正しくありません");
    // 一覧と同じ表示名を引き継ぐ（どちらも無ければドメイン名）
    const name = entry.name || (await readArticles()).articles.find((a) => a.feed === feed)?.source || new URL(feed).hostname.replace(/^www\./, "");
    const added = (await addWatchSite({ name, feed, site: feed })).find((s) => s.feed === feed)!;
    try {
      await removeFeed(feed);
    } catch (e) {
      await removeWatchSite(added.id);
      throw e;
    }
    return { name: added.name };
  }

  if (!site) throw new WatchlistError("このサイトはフォローしていません");
  if (!entry) await addFeed(feed, site.name, "manual");
  try {
    await removeWatchSite(site.id);
  } catch (e) {
    if (!entry) await removeFeed(feed);
    throw e;
  }
  return { name: site.name };
}
