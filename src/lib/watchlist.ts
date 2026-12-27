import "server-only";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data";
import type { WatchSite } from "./types";

const WATCH_FILE = path.join(DATA_DIR, "watchlist.json");
export const MAX_WATCH_SITES = 30;

async function load(): Promise<WatchSite[]> {
  try {
    const raw = JSON.parse(await fs.readFile(WATCH_FILE, "utf8")) as { sites?: WatchSite[] };
    return Array.isArray(raw.sites) ? raw.sites : [];
  } catch {
    return [];
  }
}

async function save(sites: WatchSite[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${WATCH_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ sites }, null, 2) + "\n", "utf8");
  await fs.rename(tmp, WATCH_FILE);
}

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export function listWatchSites(): Promise<WatchSite[]> {
  return load();
}

export class WatchlistError extends Error {}

export function addWatchSite(input: { name: string; feed: string; site: string }): Promise<WatchSite[]> {
  return serialize(async () => {
    const sites = await load();
    if (sites.some((s) => s.feed === input.feed)) {
      throw new WatchlistError("このサイトはすでに登録されています");
    }
    if (sites.length >= MAX_WATCH_SITES) {
      throw new WatchlistError(`登録できるのは${MAX_WATCH_SITES}サイトまでです`);
    }
    sites.push({
      id: createHash("sha1").update(input.feed).digest("hex").slice(0, 10),
      name: input.name.trim().slice(0, 60) || new URL(input.feed).hostname,
      feed: input.feed,
      site: input.site,
      added_at: new Date().toISOString(),
    });
    await save(sites);
    return sites;
  });
}

export function removeWatchSite(id: string): Promise<WatchSite[]> {
  return serialize(async () => {
    const sites = (await load()).filter((s) => s.id !== id);
    await save(sites);
    return sites;
  });
}

/** このサイトの新着を通知するか（端末側の「フォローの新着」がオンのときに効く） */
export function setWatchSiteNotify(id: string, notify: boolean): Promise<WatchSite[]> {
  return serialize(async () => {
    const sites = await load();
    const site = sites.find((s) => s.id === id);
    if (!site) throw new WatchlistError("このサイトは登録されていません");
    if (notify) delete site.notify;
    else site.notify = false;
    await save(sites);
    return sites;
  });
}
