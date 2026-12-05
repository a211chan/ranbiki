import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data";

/** 購読フィード（AIが関心度で選別してフィード画面に出す）。1行1URL・# はコメント。Git管理外 */
const FEEDS_FILE = path.join(DATA_DIR, "feeds.txt");
/** feeds.txt がまだ無いときに使うひな形（Git管理） */
export const SAMPLE_FEEDS_FILE = path.join(DATA_DIR, "feeds.sample.txt");
export const MAX_FEEDS = 40;

export class FeedsError extends Error {}

async function readLines(): Promise<string[]> {
  try {
    return (await fs.readFile(FEEDS_FILE, "utf8")).split(/\r?\n/);
  } catch {
    try {
      return (await fs.readFile(SAMPLE_FEEDS_FILE, "utf8")).split(/\r?\n/);
    } catch {
      return ["# 1行1URL。# で始まる行はコメント"];
    }
  }
}

export async function listFeeds(): Promise<string[]> {
  return (await readLines()).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** フィードURLを末尾に追加する（コメント行で名前を添える）。ほかの行はそのまま残す */
export function addFeed(feed: string, name: string): Promise<string[]> {
  return serialize(async () => {
    const lines = await readLines();
    const feeds = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    if (feeds.includes(feed)) throw new FeedsError("このフィードはすでに購読しています");
    if (feeds.length >= MAX_FEEDS) throw new FeedsError(`購読できるのは${MAX_FEEDS}フィードまでです`);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const label = name.replace(/[\r\n]+/g, " ").trim().slice(0, 60);
    lines.push(`# ${label || new URL(feed).hostname}（チューニングから追加）`, feed);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${FEEDS_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, lines.join("\n") + "\n", "utf8");
    await fs.rename(tmp, FEEDS_FILE);
    return [...feeds, feed];
  });
}
