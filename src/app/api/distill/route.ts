import { connection } from "next/server";
import { dismissDrop, getDrop } from "@/lib/distill";

/** 今日の「蒸留の一滴」。まだ閉じていないときだけ中身がある（?again=1 は閉じた後の見直し用） */
export async function GET(req: Request) {
  await connection();
  const again = new URL(req.url).searchParams.get("again") === "1";
  return Response.json({ drop: await getDrop(again) }, { headers: { "Cache-Control": "no-store" } });
}

/** 今日の一滴を閉じたことを記録する（その日はもう出さない） */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { date?: unknown; dismissed?: unknown } | null;
  if (typeof body?.date !== "string" || body.dismissed !== true) {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }
  try {
    await dismissDrop(body.date);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "記録できませんでした" }, { status: 500 });
  }
}
