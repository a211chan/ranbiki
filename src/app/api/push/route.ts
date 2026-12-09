import { connection } from "next/server";
import { getPushStatus, PushError, removeSubscription, saveSubscription, sendTest } from "@/lib/push";

/**
 * 通知（Web Push）の登録と端末ごとの設定。
 * POST { action: "status", endpoint? }                 … 公開鍵・登録台数・この端末の設定
 * POST { action: "save", subscription, prefs, label? } … この端末を登録／設定を更新
 * POST { action: "remove", endpoint }                  … この端末の登録を外す
 * POST { action: "test", endpoint }                    … テスト通知を送る
 */
export async function POST(req: Request) {
  await connection();
  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    endpoint?: unknown;
    subscription?: unknown;
    prefs?: unknown;
    label?: unknown;
  } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : undefined;
  const headers = { "Cache-Control": "no-store" };
  try {
    switch (body?.action) {
      case "status":
        return Response.json(await getPushStatus(endpoint), { headers });
      case "save":
        return Response.json(
          await saveSubscription(body.subscription, body.prefs, typeof body.label === "string" ? body.label : ""),
          { headers },
        );
      case "remove":
        if (!endpoint) break;
        return Response.json(await removeSubscription(endpoint), { headers });
      case "test":
        if (!endpoint) break;
        return Response.json(await sendTest(endpoint), { headers });
    }
  } catch (e) {
    const message = e instanceof PushError ? e.message : "通知の設定を保存できませんでした";
    return Response.json({ error: message }, { status: e instanceof PushError ? 400 : 500, headers });
  }
  return Response.json({ error: "リクエストが正しくありません" }, { status: 400, headers });
}
