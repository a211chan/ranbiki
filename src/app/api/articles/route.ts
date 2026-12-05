import { connection } from "next/server";
import { readCategories } from "@/lib/categoryStore";
import { readArticles } from "@/lib/data";
import type { ArticlesFile } from "@/lib/types";

export async function GET() {
  await connection();
  const [data, categories] = await Promise.all([readArticles(), readCategories()]);
  const body: ArticlesFile = { ...data, categories };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
