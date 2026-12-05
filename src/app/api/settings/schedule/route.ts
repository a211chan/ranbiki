import { connection } from "next/server";
import { getSettingsStatus, replanSchedule } from "@/lib/settings";

/** 自動更新の時刻を、いまの閲覧傾向で決め直す */
export async function POST() {
  await connection();
  try {
    await replanSchedule();
  } catch {
    return Response.json({ error: "更新時刻を決め直せませんでした" }, { status: 500 });
  }
  return Response.json(await getSettingsStatus());
}
