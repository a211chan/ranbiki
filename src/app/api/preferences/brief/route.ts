import { connection } from "next/server";
import { buildProfileBrief } from "@/lib/profileBrief";

/** 別のAIにプロファイルの書き直しを頼むための依頼文（アプリでコピーして貼る） */
export async function GET() {
  await connection();
  return Response.json({ brief: await buildProfileBrief() }, { headers: { "Cache-Control": "no-store" } });
}
