import { connection } from "next/server";
import { readPreferences, writePreferences } from "@/lib/data";

export async function GET() {
  await connection();
  return Response.json(
    { preferences: await readPreferences() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PUT(req: Request) {
  const body = (await req.json().catch(() => null)) as { preferences?: unknown } | null;
  if (typeof body?.preferences !== "string") {
    return Response.json({ error: "preferences (string) is required" }, { status: 400 });
  }
  const saved = await writePreferences(body.preferences);
  return Response.json({ preferences: saved });
}
