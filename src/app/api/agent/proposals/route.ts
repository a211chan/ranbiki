import { connection } from "next/server";
import { authenticateAgent, readSmallJson } from "@/lib/agentAuth";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import type { Proposal } from "@/lib/types";
import { ProposalError, addProposal, checkQuota, cleanText, listProposals } from "@/lib/proposals";

/** 受付時のフィード確認にかける時間の上限 */
const VERIFY_BUDGET_MS = 15_000;

/**
 * エージェント向け: 購読フィードの提案を保留に入れる。要 Authorization: Bearer。
 * { url, name, reason } — ここでは feeds.txt は変わらない。追加はアプリでユーザーが承認したときだけ。
 * 削除・承認・カテゴリ作成はエージェントには出さない
 */
export async function POST(req: Request) {
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  let body: { url?: unknown; name?: unknown; reason?: unknown } | null;
  try {
    body = (await readSmallJson(req)) as typeof body;
  } catch (e) {
    return Response.json(
      { error: e instanceof RangeError ? "本文が大きすぎます" : "JSONを送ってください" },
      { status: e instanceof RangeError ? 413 : 400 },
    );
  }
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url || url.length > 2000) return Response.json({ error: "url を指定してください" }, { status: 400 });
  const name = cleanText(body?.name, 60);
  const reason = cleanText(body?.reason, 200);
  if (!name || !reason) return Response.json({ error: "name と reason を指定してください" }, { status: 400 });

  try {
    await checkQuota({ kind: "agent", agent: auth.agent }, url);
    const found = await discoverFeed(url, { budgetMs: VERIFY_BUDGET_MS });
    const p = await addProposal({
      url,
      feed: found.feed,
      name,
      reason,
      latest: found.latest,
      origin: { kind: "agent", agent: auth.agent },
    });
    console.log(`[agent] ${auth.agent} が提案: ${p.feed}`);
    return Response.json({ proposal: publicView(p) }, { status: 201 });
  } catch (e) {
    if (e instanceof DiscoveryError) return Response.json({ error: e.message, kind: e.kind }, { status: 422 });
    if (e instanceof ProposalError) return Response.json({ error: e.message }, { status: e.status });
    console.error("[agent]", e);
    return Response.json({ error: "提案を受け付けられませんでした" }, { status: 500 });
  }
}

/** エージェント向け: 自分が出した提案（フィード・プロファイル改善案）と、その状態 */
export async function GET(req: Request) {
  await connection();
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  const mine = (await listProposals()).filter((p) => p.origin.kind === "agent" && p.origin.agent === auth.agent);
  return Response.json({ proposals: mine.map(publicView) }, { headers: { "Cache-Control": "no-store" } });
}

function publicView(p: Proposal) {
  const common = { id: p.id, status: p.status, created_at: p.created_at, decided_at: p.decided_at };
  return p.type === "preferences"
    ? { type: "preferences" as const, ...common, reverted: !!p.reverted }
    : { type: "feed" as const, ...common, url: p.url, feed: p.feed, name: p.name, decided_to: p.decided_to };
}
