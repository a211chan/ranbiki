import { connection } from "next/server";
import { readArticles } from "@/lib/data";
import { getFetchStatus, startFetch } from "@/lib/fetchJob";
import type { FetchStatus } from "@/lib/types";

/** 取得バッチの進捗と、記事データの生成時刻（自動更新の反映確認に使う） */
export async function GET() {
  await connection();
  const { generated_at } = await readArticles();
  const body: FetchStatus = { ...getFetchStatus(), articlesGeneratedAt: generated_at ?? null };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** 取得バッチを開始（実行中なら 409 と現在の状態） */
export async function POST() {
  const { started, status } = startFetch();
  return Response.json(status, { status: started ? 202 : 409 });
}
