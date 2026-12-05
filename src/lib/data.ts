import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Article, ArticlesFile } from "./types";

export const DATA_DIR = process.env.RANBIKI_DATA_DIR
  ? path.resolve(process.env.RANBIKI_DATA_DIR)
  : path.join(process.cwd(), "data");

const ARTICLES = path.join(DATA_DIR, "articles.json");
const SAMPLE_ARTICLES = path.join(DATA_DIR, "articles.sample.json");
const READER = path.join(DATA_DIR, "reader.json");
const PREFERENCES = path.join(DATA_DIR, "preferences.md");
const SAMPLE_PREFERENCES = path.join(DATA_DIR, "preferences.sample.md");

/** preferences.md の目安上限（文字数）。超えた分は切り詰める。 */
export const PREFERENCES_SOFT_LIMIT = 500;
const PREFERENCES_HARD_LIMIT = 800;

export function normalizeArticle(raw: Partial<Article>): Article | null {
  if (!raw || !raw.title || !raw.url) return null;
  // href に入るため http(s) 以外（javascript: 等）は弾く
  if (!/^https?:\/\//i.test(raw.url)) return null;
  // カテゴリはチューニングで増減するので、ここでは形式だけ確かめる（定義に無いものは画面で「その他」）
  const category = typeof raw.category === "string" && /^[a-z][a-z0-9_]{0,19}$/.test(raw.category) ? raw.category : "other";
  return {
    id: String(raw.id ?? raw.url),
    title: raw.title,
    url: raw.url,
    source: raw.source ?? "",
    published: raw.published ?? "",
    category,
    summary: raw.summary ?? "",
    score: Math.max(0, Math.min(100, Number(raw.score ?? 50))),
    reason: raw.reason ?? "",
    ...(typeof raw.ai_score === "number" && { ai_score: raw.ai_score }),
    ...(typeof raw.boost === "number" && raw.boost !== 0 && { boost: raw.boost }),
    ...(raw.boost_reason && { boost_reason: String(raw.boost_reason) }),
    ...(typeof raw.feed === "string" && /^https?:\/\//i.test(raw.feed) && { feed: raw.feed }),
    ...(raw.watched === true && { watched: true }),
  };
}

async function readArticlesFile(file: string, forceDummy: boolean): Promise<ArticlesFile> {
  const json = JSON.parse(await fs.readFile(file, "utf8")) as Partial<ArticlesFile>;
  const articles = (json.articles ?? [])
    .map(normalizeArticle)
    .filter((a): a is Article => a !== null);
  return { generated_at: json.generated_at ?? null, is_dummy: forceDummy || !!json.is_dummy, articles };
}

/**
 * 取得済みの articles.json を返す。まだ一度も取得していない（ファイルが無い）ときは
 * Git 管理のダミー articles.sample.json を返し、APIキー無しでも UI を確認できるようにする。
 */
export async function readArticles(): Promise<ArticlesFile> {
  try {
    return await readArticlesFile(ARTICLES, false);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("[articles] articles.json を読み込めません", e);
      return { generated_at: null, is_dummy: false, articles: [] };
    }
  }
  try {
    return await readArticlesFile(SAMPLE_ARTICLES, true);
  } catch {
    return { generated_at: null, is_dummy: false, articles: [] };
  }
}

/** フォロー中のサイトの記事（RSSリーダー画面用。新しい順） */
export async function readReaderItems(): Promise<Article[]> {
  try {
    const json = JSON.parse(await fs.readFile(READER, "utf8")) as { items?: Partial<Article>[] };
    return (json.items ?? [])
      .map(normalizeArticle)
      .filter((a): a is Article => a !== null)
      .sort((a, b) => b.published.localeCompare(a.published));
  } catch {
    return [];
  }
}

/** preferences.md（Git管理外）を返す。まだ無いときはひな形 preferences.sample.md を返す */
export async function readPreferences(): Promise<string> {
  for (const file of [PREFERENCES, SAMPLE_PREFERENCES]) {
    try {
      return await fs.readFile(file, "utf8");
    } catch {
      /* 次の候補へ */
    }
  }
  return "";
}

/** 単一ファイル上書き方式。一時ファイル経由でアトミックに置き換える。 */
export async function writePreferences(text: string): Promise<string> {
  let body = text.replace(/\r\n/g, "\n").trim();
  if (body.length > PREFERENCES_HARD_LIMIT) body = body.slice(0, PREFERENCES_HARD_LIMIT);
  body += "\n";
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${PREFERENCES}.${process.pid}.tmp`;
  await fs.writeFile(tmp, body, "utf8");
  await fs.rename(tmp, PREFERENCES);
  return body;
}
