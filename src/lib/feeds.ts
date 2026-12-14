import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data";
import type { FeedOrigin } from "./types";

/** 購読フィード（AIが関心度で選別してフィード画面に出す）。1行1URL・# はコメント。Git管理外 */
const FEEDS_FILE = path.join(DATA_DIR, "feeds.txt");
/** feeds.txt がまだ無いときに使うひな形（Git管理） */
export const SAMPLE_FEEDS_FILE = path.join(DATA_DIR, "feeds.sample.txt");
export const MAX_FEEDS = 40;

export class FeedsError extends Error {}

/**
 * アプリが追加したときに URL の直前へ書くコメント: `# 名前（チューニングから追加）`。
 * 一覧ではこれを表示名と追加元として読む。手書きのコメントは名前として扱わない（見出しのこともあるため）
 */
const ORIGIN_LABELS: Record<Exclude<FeedOrigin, "file">, string> = {
  tune: "チューニングから追加",
  manual: "手動で追加",
  agent: "外部AIの提案から追加",
};
const AUTO_COMMENT = new RegExp(`^#\\s*(.*?)（(${Object.values(ORIGIN_LABELS).join("|")})）\\s*$`);

function parseAutoComment(line: string | undefined): { name: string; origin: FeedOrigin } | null {
  const m = line?.trim().match(AUTO_COMMENT);
  if (!m) return null;
  const origin = (Object.keys(ORIGIN_LABELS) as Exclude<FeedOrigin, "file">[]).find((k) => ORIGIN_LABELS[k] === m[2])!;
  return { name: m[1].trim(), origin };
}

const isUrlLine = (l: string) => !!l.trim() && !l.trim().startsWith("#");

async function readFile(): Promise<{ lines: string[]; usingSample: boolean }> {
  try {
    return { lines: (await fs.readFile(FEEDS_FILE, "utf8")).split(/\r?\n/), usingSample: false };
  } catch {
    try {
      return { lines: (await fs.readFile(SAMPLE_FEEDS_FILE, "utf8")).split(/\r?\n/), usingSample: true };
    } catch {
      return { lines: ["# 1行1URL。# で始まる行はコメント"], usingSample: true };
    }
  }
}

async function readLines(): Promise<string[]> {
  return (await readFile()).lines;
}

export async function listFeeds(): Promise<string[]> {
  return (await readLines()).filter(isUrlLine).map((l) => l.trim());
}

export interface FeedFileEntry {
  url: string;
  /** アプリが書いたコメントの名前。手書きの行は null */
  name: string | null;
  origin: FeedOrigin;
}

/** 購読フィードを、表示名と追加元つきで feeds.txt の並び順に返す */
export async function listFeedEntries(): Promise<{ entries: FeedFileEntry[]; usingSample: boolean }> {
  const { lines, usingSample } = await readFile();
  const seen = new Set<string>();
  const entries: FeedFileEntry[] = [];
  lines.forEach((line, i) => {
    if (!isUrlLine(line)) return;
    const url = line.trim();
    if (seen.has(url)) return;
    seen.add(url);
    const auto = parseAutoComment(lines[i - 1]);
    entries.push({ url, name: auto?.name || null, origin: auto?.origin ?? "file" });
  });
  return { entries, usingSample };
}

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** 一時ファイル→rename で書く（ひな形を使っていた場合は、ここで feeds.txt が作られる） */
async function writeLines(lines: string[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FEEDS_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, lines.join("\n") + "\n", "utf8");
  await fs.rename(tmp, FEEDS_FILE);
}

/** フィードURLを末尾に追加する（コメント行で名前と追加元を添える）。ほかの行はそのまま残す */
export function addFeed(
  feed: string,
  name: string,
  origin: Exclude<FeedOrigin, "file"> = "tune",
): Promise<string[]> {
  return serialize(async () => {
    const lines = await readLines();
    const feeds = lines.filter(isUrlLine).map((l) => l.trim());
    if (feeds.includes(feed)) throw new FeedsError("このフィードはすでに購読しています");
    if (feeds.length >= MAX_FEEDS) throw new FeedsError(`購読できるのは${MAX_FEEDS}フィードまでです`);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    // 括弧は追加元の印に使うので、名前からは外す
    const label = name.replace(/[\r\n]+/g, " ").replace(/[（）]/g, " ").trim().slice(0, 60);
    lines.push(`# ${label || new URL(feed).hostname}（${ORIGIN_LABELS[origin]}）`, feed);
    await writeLines(lines);
    return [...feeds, feed];
  });
}

/**
 * フィードURLの行と、その直前にアプリが書いたコメント行を消す。
 * 手書きのコメント（見出しなど）は残す
 */
export function removeFeed(feed: string): Promise<string[]> {
  return serialize(async () => {
    const lines = await readLines();
    const drop = new Set<number>();
    lines.forEach((line, i) => {
      if (line.trim() !== feed) return;
      drop.add(i);
      if (parseAutoComment(lines[i - 1])) drop.add(i - 1);
    });
    if (drop.size === 0) throw new FeedsError("このフィードは購読していません");
    const next = lines.filter((_, i) => !drop.has(i));
    while (next.length && !next[next.length - 1].trim()) next.pop();
    await writeLines(next);
    return next.filter(isUrlLine).map((l) => l.trim());
  });
}
