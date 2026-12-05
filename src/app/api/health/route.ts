import { connection } from "next/server";

/** 接続確認用。Service Worker はここをキャッシュしない */
export async function GET() {
  await connection();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
