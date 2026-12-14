import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { MAX_CATEGORIES, sanitizeCategories } from "./categories";
import { DATA_DIR } from "./data";
import type { CategoryDef } from "./types";

/** フィードのカテゴリ定義（チューニングで嗜好に合わせて変わる・Git管理外）。取得バッチも同じファイルを読む */
const CATEGORIES_FILE = path.join(DATA_DIR, "categories.json");
const SAMPLE_FILE = path.join(process.cwd(), "data", "categories.sample.json");

async function readFrom(file: string): Promise<CategoryDef[] | null> {
  try {
    const json = JSON.parse(await fs.readFile(file, "utf8")) as { categories?: unknown };
    return sanitizeCategories(json.categories);
  } catch {
    return null;
  }
}

export async function readCategories(): Promise<CategoryDef[]> {
  return (
    (await readFrom(CATEGORIES_FILE)) ??
    (await readFrom(SAMPLE_FILE)) ?? [{ id: "tech", label: "テック", icon: "cpu", color: "sky", guide: "すべての記事" }]
  );
}

export async function writeCategories(categories: CategoryDef[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${CATEGORIES_FILE}.${process.pid}.tmp`;
  await fs.writeFile(
    tmp,
    JSON.stringify({ updated_at: new Date().toISOString(), categories }, null, 2) + "\n",
    "utf8",
  );
  await fs.rename(tmp, CATEGORIES_FILE);
}

/**
 * カテゴリを1つ足す（チューニングで提案されたフィードを追加したとき）。
 * 最後のカテゴリは受け皿なので、その手前に入れる。足したら true。
 * すでにある・上限に達しているときは何もしない。
 */
export async function addCategory(def: CategoryDef): Promise<boolean> {
  const current = await readCategories();
  if (current.some((c) => c.id === def.id) || current.length >= MAX_CATEGORIES) return false;
  const next = sanitizeCategories([...current.slice(0, -1), def, ...current.slice(-1)]);
  if (!next) return false;
  await writeCategories(next);
  return true;
}

/** カテゴリの表示名と振り分けの説明だけ（外部AIに渡す材料） */
export async function categoryLabels(): Promise<{ id: string; label: string; guide: string }[]> {
  return (await readCategories()).map((c) => ({ id: c.id, label: c.label, guide: c.guide }));
}
