import { connection } from "next/server";
import { getSettingsStatus } from "@/lib/settings";

export async function GET() {
  await connection();
  return Response.json(await getSettingsStatus(), { headers: { "Cache-Control": "no-store" } });
}
