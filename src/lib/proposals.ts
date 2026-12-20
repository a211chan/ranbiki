import "server-only";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./data";
import { listFeeds } from "./feeds";
import { PREFERENCES_LIMIT } from "./data";
import type { FeedProposal, PreferencesProposal, Proposal, ProposalOrigin } from "./types";
import { isFeedProposal } from "./types";
import { listWatchSites } from "./watchlist";

/**
 * 外部AI（貼り付け・エージェントAPI）から届いた購読フィードの提案。
 * ここに入るだけで feeds.txt / watchlist.json は変わらない。追加はアプリでユーザーが承認したときだけ。Git管理外
 */
const FILE = path.join(DATA_DIR, "feed_proposals.json");

/** 保留中の上限（全体）。これを超える提案は受け付けない */
export const MAX_PENDING = 20;
/** 保留中のプロファイル改善案の上限。同じ送り手の新しい案が来たら、古い保留は期限切れにする */
const MAX_PENDING_PREFS = 5;
/** エージェントごとの受付数の上限（直近1時間） */
export const AGENT_HOURLY_LIMIT = 10;
/** 保留のまま30日たったら expired */
const PENDING_DAYS = 30;
/** 決定済み（承認・見送り・期限切れ）は90日残して、何が起きたか後から追えるようにする */
const KEEP_DAYS = 90;
const DAY = 86_400_000;

export class ProposalError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message);
  }
}

/** 画面に文字として出すだけだが、改行・制御文字は消して長さも切る */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

async function load(): Promise<Proposal[]> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8")) as { proposals?: Proposal[] };
    return Array.isArray(raw.proposals) ? raw.proposals : [];
  } catch {
    return [];
  }
}

async function save(proposals: Proposal[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ proposals }, null, 2) + "\n", "utf8");
  await fs.rename(tmp, FILE);
}

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** 期限切れの印付けと、古い決定済みの掃除 */
function sweep(list: Proposal[], now = Date.now()): { list: Proposal[]; changed: boolean } {
  let changed = false;
  const out: Proposal[] = [];
  for (const p of list) {
    if (p.status === "pending" && now - Date.parse(p.created_at) > PENDING_DAYS * DAY) {
      out.push({ ...p, status: "expired", decided_at: new Date(now).toISOString() });
      changed = true;
    } else if (p.status !== "pending" && now - Date.parse(p.decided_at ?? p.created_at) > KEEP_DAYS * DAY) {
      changed = true;
    } else {
      out.push(p);
    }
  }
  return { list: out, changed };
}

export function listProposals(): Promise<Proposal[]> {
  return serialize(async () => {
    const { list, changed } = sweep(await load());
    if (changed) await save(list);
    return list;
  });
}

function assertQuota(list: Proposal[], origin: ProposalOrigin, now: number) {
  if (list.filter((p) => p.status === "pending").length >= MAX_PENDING) {
    throw new ProposalError(`保留中の提案が上限（${MAX_PENDING}件）に達しています。アプリで整理してください`, 429);
  }
  if (origin.kind === "agent") {
    const recent = list.filter(
      (p) => p.origin.kind === "agent" && p.origin.agent === origin.agent && now - Date.parse(p.created_at) < 3_600_000,
    ).length;
    if (recent >= AGENT_HOURLY_LIMIT) throw new ProposalError(`提案は1時間に${AGENT_HOURLY_LIMIT}件までです`, 429);
  }
}

/** 受け付けられる状態か（フィードを取りに行く前に確かめ、上限を超えた送り手に外部アクセスをさせない） */
export async function checkQuota(origin: ProposalOrigin, url?: string): Promise<void> {
  const list = sweep(await load()).list;
  assertQuota(list, origin, Date.now());
  if (url) await assertNotKnown(list, url, origin);
}

/**
 * 購読中・フォロー中・保留中のフィードと重なっていないか。
 * エージェントからは、見送った・期限切れになった提案（決定後 KEEP_DAYS 日は記録が残る）と同じフィードも受け付けない
 */
async function assertNotKnown(list: Proposal[], feed: string, origin: ProposalOrigin) {
  const [feeds, sites] = await Promise.all([listFeeds(), listWatchSites()]);
  if (feeds.includes(feed)) throw new ProposalError("このフィードはすでに購読しています", 409);
  if (sites.some((s) => s.feed === feed)) throw new ProposalError("このサイトはすでにフォローしています", 409);
  if (list.some((p) => isFeedProposal(p) && p.status === "pending" && (p.feed === feed || p.url === feed))) {
    throw new ProposalError("同じフィードの提案がすでに保留中です", 409);
  }
  if (
    origin.kind === "agent" &&
    list.some(
      (p) =>
        isFeedProposal(p) && (p.status === "rejected" || p.status === "expired") && (p.feed === feed || p.url === feed),
    )
  ) {
    throw new ProposalError(`このフィードは最近見送られています（${KEEP_DAYS}日間は再提案できません）`, 409);
  }
}

export interface NewProposal {
  url: string;
  feed: string;
  name: string;
  reason: string;
  latest: string[];
  origin: ProposalOrigin;
  related?: FeedProposal["related"];
}

/**
 * 確認済みのフィードを保留に入れる。購読中・フォロー中・保留中と重なるもの、上限を超えるものは断る
 */
export function addProposal(input: NewProposal): Promise<FeedProposal> {
  return serialize(async () => {
    const now = Date.now();
    const { list } = sweep(await load(), now);
    await assertNotKnown(list, input.feed, input.origin);
    assertQuota(list, input.origin, now);
    const proposal: FeedProposal = {
      id: randomUUID(),
      url: input.url.slice(0, 2000),
      feed: input.feed,
      name: cleanText(input.name, 60) || new URL(input.feed).hostname,
      reason: cleanText(input.reason, 200),
      latest: input.latest.map((t) => cleanText(t, 120)).filter(Boolean).slice(0, 3),
      ...(input.related && { related: input.related }),
      origin: input.origin,
      status: "pending",
      created_at: new Date(now).toISOString(),
    };
    await save([...list, proposal]);
    return proposal;
  });
}

/** 保留中の提案を取り出す（承認・見送りの前に確かめる） */
export async function getPending(id: string): Promise<Proposal> {
  const p = (await listProposals()).find((x) => x.id === id);
  if (!p) throw new ProposalError("提案が見つかりません", 404);
  if (p.status !== "pending") throw new ProposalError("この提案はすでに処理済みです", 409);
  return p;
}

/** 提案の結果を記録する */
export function decideProposal(
  id: string,
  result: Partial<Pick<FeedProposal, "status" | "decided_to" | "error" | "removed_related">> & Partial<Pick<PreferencesProposal, "previous" | "applied">>,
): Promise<Proposal[]> {
  return serialize(async () => {
    const { list } = sweep(await load());
    const next = list.map((p) =>
      p.id === id && p.status === "pending"
        ? ({ ...p, ...result, decided_at: new Date().toISOString() } as Proposal)
        : p,
    );
    await save(next);
    return next;
  });
}

/**
 * プロファイル本文の整形: 改行は残し、ほかの制御文字・双方向制御文字は消す。
 * 上限（PREFERENCES_LIMIT）を超えるものは受け付けない（勝手に切ると意味が変わるため）
 */
export function cleanProfile(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) throw new ProposalError("プロファイルの本文が空です", 400);
  if (text.length > PREFERENCES_LIMIT) {
    throw new ProposalError(`プロファイルは${PREFERENCES_LIMIT}文字以内にしてください（${text.length}文字）`, 422);
  }
  return text;
}

/** プロファイルの改善案を保留に入れる（preferences.md はまだ変えない） */
export function addPreferencesProposal(input: {
  text: string;
  base: string;
  reason: string;
  origin: ProposalOrigin;
}): Promise<PreferencesProposal> {
  return serialize(async () => {
    const now = Date.now();
    let { list } = sweep(await load(), now);
    assertQuota(list, input.origin, now);
    if (input.text.trim() === input.base.trim()) throw new ProposalError("いまのプロファイルと同じ内容です", 409);
    const sameSource = (p: Proposal) =>
      p.type === "preferences" &&
      p.status === "pending" &&
      p.origin.kind === input.origin.kind &&
      (p.origin.kind !== "agent" || input.origin.kind !== "agent" || p.origin.agent === input.origin.agent);
    // 同じ送り手の古い案は、新しい案で置き換わったものとして期限切れにする
    list = list.map((p) =>
      sameSource(p) ? ({ ...p, status: "expired", decided_at: new Date(now).toISOString() } as Proposal) : p,
    );
    if (list.filter((p) => p.type === "preferences" && p.status === "pending").length >= MAX_PENDING_PREFS) {
      throw new ProposalError(`保留中のプロファイル改善案が上限（${MAX_PENDING_PREFS}件）に達しています`, 429);
    }
    const proposal: PreferencesProposal = {
      type: "preferences",
      id: randomUUID(),
      text: input.text,
      base: input.base,
      reason: cleanText(input.reason, 200),
      origin: input.origin,
      status: "pending",
      created_at: new Date(now).toISOString(),
    };
    await save([...list, proposal]);
    return proposal;
  });
}

/** 反映を取り消したことを記録する */
export function markReverted(id: string): Promise<Proposal[]> {
  return serialize(async () => {
    const { list } = sweep(await load());
    const next = list.map((p) => (p.id === id && p.type === "preferences" ? { ...p, reverted: true } : p));
    await save(next);
    return next;
  });
}
