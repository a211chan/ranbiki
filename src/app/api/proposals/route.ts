import { connection } from "next/server";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import { FeedsError, addFeed, removeFeed } from "@/lib/feeds";
import { readPreferences, writePreferences } from "@/lib/data";
import {
  ProposalError,
  addPreferencesProposal,
  addProposal,
  checkQuota,
  cleanProfile,
  cleanText,
  decideProposal,
  getPending,
  listProposals,
  markReverted,
} from "@/lib/proposals";
import type { FeedProposal, Proposal } from "@/lib/types";
import { WatchlistError, addWatchSite } from "@/lib/watchlist";

/** 貼り付け1回で取り込むURLの上限 */
const MAX_IMPORT = 8;
const VERIFY_BUDGET_MS = 15_000;
/** 画面に出す決定済みの件数 */
const RECENT_DECIDED = 10;

async function view(): Promise<{ proposals: Proposal[]; preferences: string }> {
  const all = await listProposals();
  const pending = all.filter((p) => p.status === "pending").reverse();
  const decided = all
    .filter((p) => p.status !== "pending")
    .sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? ""))
    .slice(0, RECENT_DECIDED);
  // 改善案のカードで差分を出すため、いまのプロファイルも返す
  return { proposals: [...pending, ...decided], preferences: await readPreferences() };
}

/** 保留中の提案（新しい順）と、最近決めたもの */
export async function GET() {
  await connection();
  return Response.json(await view(), { headers: { "Cache-Control": "no-store" } });
}

interface Extracted {
  url: string;
  name: string;
  reason: string;
}

/**
 * 別のAIの返答（貼り付けたテキスト）から URL を拾う。
 * Markdown のリンク [名前](URL) はその名前を、それ以外は同じ行の URL より前を名前、後ろを理由として使う
 */
function extractUrls(text: string): Extracted[] {
  const out: Extracted[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const md = [...line.matchAll(/\[([^\]]{1,120})\]\((https?:\/\/[^)\s]+)\)/g)];
    const bare = [...line.matchAll(/https?:\/\/[^\s<>"'`）)\]】」]+/g)];
    const found = md.length
      ? md.map((m) => ({ url: m[2], name: m[1], rest: line.replace(m[0], " ") }))
      : bare.map((m) => {
          const before = line.slice(0, m.index);
          const after = line.slice((m.index ?? 0) + m[0].length);
          return { url: m[0], name: before, rest: after };
        });
    for (const f of found) {
      const url = f.url.replace(/[.,;:!?。、]+$/, "");
      if (seen.has(url)) continue;
      seen.add(url);
      const strip = (s: string) =>
        s
          .replace(/^[\s\-*・>#\d.)）]+/, "")
          .replace(/[*_`]/g, "")
          .replace(/[\s:：—–\-（(]+$/, "")
          .replace(/^[\s:：—–\-）)]+/, "");
      out.push({ url, name: cleanText(strip(f.name), 60), reason: cleanText(strip(f.rest), 200) });
      if (out.length >= MAX_IMPORT) return out;
    }
  }
  return out;
}

/**
 * { text } — 別のAIの返答を貼り付けて、含まれる URL を確かめてから保留に入れる。
 * ここではまだ追加しない（カードで承認する）
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { text?: unknown; type?: unknown; reason?: unknown } | null;
  if (body?.type === "preferences") return importPreferences(body.text, body.reason);
  const text = typeof body?.text === "string" ? body.text.slice(0, 20_000) : "";
  const items = extractUrls(text);
  if (items.length === 0) {
    return Response.json({ error: "URL（https://〜）が見つかりませんでした" }, { status: 400 });
  }
  try {
    await checkQuota({ kind: "import" });
  } catch (e) {
    if (e instanceof ProposalError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }

  // 確認は並列に、保留への書き込みは順に（重複・上限の判定を正しくするため）
  const checks = await Promise.allSettled(items.map((it) => discoverFeed(it.url, { budgetMs: VERIFY_BUDGET_MS })));
  const added: FeedProposal[] = [];
  const rejected: { url: string; name: string; reason: string }[] = [];
  for (const [i, r] of checks.entries()) {
    const it = items[i];
    if (r.status === "rejected") {
      const msg = r.reason instanceof DiscoveryError ? r.reason.message : "フィードを確認できませんでした";
      rejected.push({ url: it.url, name: it.name, reason: msg });
      continue;
    }
    try {
      added.push(
        await addProposal({
          url: it.url,
          feed: r.value.feed,
          name: it.name || r.value.title,
          reason: it.reason,
          latest: r.value.latest,
          origin: { kind: "import" },
        }),
      );
    } catch (e) {
      if (!(e instanceof ProposalError)) throw e;
      rejected.push({ url: it.url, name: it.name, reason: e.message });
    }
  }
  return Response.json({ ...(await view()), added: added.length, rejected });
}

/** 別のAIが書いたプロファイル案（全文）を貼り付けて保留に入れる。反映はカードで差分を見てから */
async function importPreferences(rawText: unknown, rawReason: unknown) {
  try {
    const p = await addPreferencesProposal({
      text: cleanProfile(rawText),
      base: await readPreferences(),
      reason: cleanText(rawReason, 200) || "貼り付けたプロファイル案",
      origin: { kind: "import" },
    });
    return Response.json({ ...(await view()), added: 1, id: p.id });
  } catch (e) {
    if (e instanceof ProposalError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

type Action = "feed" | "follow" | "reject" | "apply" | "revert";
const ACTIONS: Action[] = ["feed", "follow", "reject", "apply", "revert"];

/**
 * { id, action, text?, removeRelated? } — 保留中の提案を決める。
 * 代わり（related.kind = alternative）の提案を "feed" で承認するとき removeRelated: true なら、きっかけのフィードの購読をやめる
 * フィード: "feed"（購読フィードに追加）/ "follow" / "reject"。承認時はフィードをもう一度確かめる
 * プロファイル改善案: "apply"（text を渡すと手直しした内容で反映）/ "reject" / "revert"（反映を取り消す）
 */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    id?: unknown;
    action?: unknown;
    text?: unknown;
    removeRelated?: unknown;
  } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const action = body?.action as Action;
  if (!id || !ACTIONS.includes(action)) {
    return Response.json({ error: "id と action を指定してください" }, { status: 400 });
  }
  try {
    if (action === "revert") return await revert(id);
    const p = await getPending(id);
    if (action === "reject") {
      await decideProposal(id, { status: "rejected" });
      return Response.json(await view());
    }
    if (p.type === "preferences") {
      if (action !== "apply") return Response.json({ error: "この提案には使えない操作です" }, { status: 400 });
      const text = body?.text === undefined ? p.text : cleanProfile(body.text);
      const previous = await readPreferences();
      const applied = await writePreferences(text);
      await decideProposal(id, { status: "accepted", previous, applied });
      return Response.json({ ...(await view()), accepted: "preferences" });
    }
    if (action !== "feed" && action !== "follow") {
      return Response.json({ error: "この提案には使えない操作です" }, { status: 400 });
    }
    const found = await discoverFeed(p.feed, { budgetMs: VERIFY_BUDGET_MS });
    let removedRelated = false;
    if (action === "feed") {
      await addFeed(found.feed, p.name, "agent");
      if (body?.removeRelated === true && p.related?.kind === "alternative") {
        // 追加はもう済んでいるので、きっかけのフィードを外せなくても承認は記録する（購読一覧から外せる）
        removedRelated = await removeFeed(p.related.feed).then(
          () => true,
          (e) => {
            if (!(e instanceof FeedsError)) throw e;
            return false;
          },
        );
      }
    } else {
      await addWatchSite({ name: p.name, feed: found.feed, site: p.url });
    }
    await decideProposal(id, {
      status: "accepted",
      decided_to: action,
      ...(removedRelated && { removed_related: true }),
    });
    return Response.json({ ...(await view()), accepted: action });
  } catch (e) {
    if (e instanceof ProposalError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof DiscoveryError || e instanceof FeedsError || e instanceof WatchlistError) {
      return Response.json({ error: e.message }, { status: 422 });
    }
    console.error("[proposals]", e);
    return Response.json({ error: "処理できませんでした" }, { status: 500 });
  }
}

/**
 * 反映したプロファイル改善案を取り消す（反映前のプロファイルに戻す）。
 * 反映のあとでプロファイルが変わっていたら（チューニングで更新したなど）、上書きしないよう断る
 */
async function revert(id: string) {
  const p = (await listProposals()).find((x) => x.id === id);
  if (!p || p.type !== "preferences" || p.status !== "accepted" || p.previous === undefined) {
    throw new ProposalError("取り消せる提案ではありません", 409);
  }
  if (p.reverted) throw new ProposalError("すでに取り消しています", 409);
  const current = (await readPreferences()).trim();
  if (current !== (p.applied ?? p.text).trim()) {
    throw new ProposalError("反映のあとでプロファイルが変わっているため、取り消せません", 409);
  }
  await writePreferences(p.previous);
  await markReverted(id);
  return Response.json({ ...(await view()), reverted: true });
}
