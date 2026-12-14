import { connection } from "next/server";
import { authenticateAgent, readSmallJson } from "@/lib/agentAuth";
import { categoryLabels } from "@/lib/categoryStore";
import { PREFERENCES_LIMIT, readPreferences } from "@/lib/data";
import { ProposalError, addPreferencesProposal, cleanProfile, cleanText, listProposals } from "@/lib/proposals";
import { recentEngagement } from "@/lib/userState";

/**
 * エージェント向け: 嗜好プロファイルの改善案を考える材料（読み取り専用）。要 Authorization: Bearer。
 * いまのプロファイル・カテゴリ名・直近14日の行動（記事タイトル・配信元・カテゴリ・日付だけ）・保留中の自分の案
 */
export async function GET(req: Request) {
  await connection();
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  const [preferences, categories, engagement, proposals] = await Promise.all([
    readPreferences(),
    categoryLabels(),
    recentEngagement(),
    listProposals(),
  ]);
  const pending = proposals.find(
    (p) =>
      p.type === "preferences" && p.status === "pending" && p.origin.kind === "agent" && p.origin.agent === auth.agent,
  );
  return Response.json(
    {
      preferences,
      maxChars: PREFERENCES_LIMIT,
      categories,
      engagement,
      pendingProposalId: pending?.id ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * エージェント向け: プロファイルの改善案（全文）を保留に入れる。{ text, reason }。
 * preferences.md は変わらない。アプリで差分を見て承認したときだけ置き換わる。
 * 同じエージェントの前の案がまだ保留なら、この案で置き換える
 */
export async function POST(req: Request) {
  const auth = authenticateAgent(req);
  if (!auth.ok) return auth.response;
  let body: { text?: unknown; reason?: unknown } | null;
  try {
    body = (await readSmallJson(req, 8192)) as typeof body;
  } catch (e) {
    return Response.json(
      { error: e instanceof RangeError ? "本文が大きすぎます" : "JSONを送ってください" },
      { status: e instanceof RangeError ? 413 : 400 },
    );
  }
  try {
    const text = cleanProfile(body?.text);
    const reason = cleanText(body?.reason, 200);
    if (!reason) return Response.json({ error: "reason を指定してください" }, { status: 400 });
    const p = await addPreferencesProposal({
      text,
      base: await readPreferences(),
      reason,
      origin: { kind: "agent", agent: auth.agent },
    });
    console.log(`[agent] ${auth.agent} がプロファイル改善案を提出（${text.length}文字）`);
    return Response.json({ proposal: { id: p.id, status: p.status, created_at: p.created_at } }, { status: 201 });
  } catch (e) {
    if (e instanceof ProposalError) return Response.json({ error: e.message }, { status: e.status });
    console.error("[agent]", e);
    return Response.json({ error: "改善案を受け付けられませんでした" }, { status: 500 });
  }
}
