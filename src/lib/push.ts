import "server-only";
import { execFile } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR } from "./data";
import type { NotifyPrefs, PushStatus } from "./types";

const run = promisify(execFile);
const KEYS_FILE = path.join(DATA_DIR, "push_keys.json");
const SUBS_FILE = path.join(DATA_DIR, "push_subscriptions.json");
const NOTIFY_RUNNER = "scripts/run_notify.sh";
/** 登録できる端末の上限（個人用なので少なめ） */
const MAX_DEVICES = 10;

export const DEFAULT_PREFS: NotifyPrefs = {
  morning: false,
  noon: false,
  evening: false,
  follow: false,
  digest: true,
  digestTime: "21:00",
};

export class PushError extends Error {}

interface StoredSubscription {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  prefs: NotifyPrefs;
  label: string;
  created_at: string;
  updated_at: string;
}

interface SubsFile {
  subscriptions: StoredSubscription[];
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, data: unknown, mode?: number): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", ...(mode && { mode }) });
  await fs.rename(tmp, file);
  if (mode) await fs.chmod(file, mode);
}

/** 端末の識別子。endpoint は長いURLなので、そのハッシュを使う */
export function deviceId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 16);
}

/** VAPID鍵（P-256）。無ければ作る。秘密鍵は本人のみ読み書き可のファイルに置き、画面には出さない */
async function publicKey(): Promise<string> {
  const saved = await readJson<{ publicKey?: string; privateKey?: string }>(KEYS_FILE, {});
  if (saved.publicKey && saved.privateKey) return saved.publicKey;

  const { publicKey: pub, privateKey: priv } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pub.export({ format: "jwk" });
  const raw = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x as string, "base64url"),
    Buffer.from(jwk.y as string, "base64url"),
  ]);
  const keys = {
    publicKey: raw.toString("base64url"),
    // notify.py（pywebpush）は32バイトの生の秘密鍵を base64url で受け取れる
    privateKey: priv.export({ format: "jwk" }).d as string,
    created_at: new Date().toISOString(),
  };
  await writeJson(KEYS_FILE, keys, 0o600);
  return keys.publicKey;
}

async function readSubs(): Promise<SubsFile> {
  const data = await readJson<Partial<SubsFile>>(SUBS_FILE, {});
  return { subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : [] };
}

const HM = /^([01]\d|2[0-3]):(00|15|30|45)$/;

export function normalizePrefs(raw: unknown): NotifyPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof NotifyPrefs, unknown>>;
  const flag = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    morning: flag(p.morning, DEFAULT_PREFS.morning),
    noon: flag(p.noon, DEFAULT_PREFS.noon),
    evening: flag(p.evening, DEFAULT_PREFS.evening),
    follow: flag(p.follow, DEFAULT_PREFS.follow),
    digest: flag(p.digest, DEFAULT_PREFS.digest),
    digestTime: typeof p.digestTime === "string" && HM.test(p.digestTime) ? p.digestTime : DEFAULT_PREFS.digestTime,
  };
}

/** ブラウザの PushSubscription.toJSON() の形を確かめる */
export function parseSubscription(raw: unknown): { endpoint: string; keys: { p256dh: string; auth: string } } {
  const s = (raw && typeof raw === "object" ? raw : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof s.endpoint === "string" ? s.endpoint : "";
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new PushError("通知の登録情報が正しくありません");
  }
  const b64 = /^[A-Za-z0-9_-]{8,200}={0,2}$/;
  const p256dh = s.keys?.p256dh;
  const auth = s.keys?.auth;
  if (url.protocol !== "https:" || endpoint.length > 2048 || typeof p256dh !== "string" || typeof auth !== "string" || !b64.test(p256dh) || !b64.test(auth)) {
    throw new PushError("通知の登録情報が正しくありません");
  }
  return { endpoint, keys: { p256dh, auth } };
}

export async function getPushStatus(endpoint?: string): Promise<PushStatus> {
  const [key, subs] = await Promise.all([publicKey(), readSubs()]);
  const mine = endpoint ? subs.subscriptions.find((s) => s.endpoint === endpoint) : undefined;
  return { publicKey: key, devices: subs.subscriptions.length, prefs: mine ? normalizePrefs(mine.prefs) : null };
}

/** 端末を登録する（登録済みなら設定と鍵を更新する） */
export async function saveSubscription(rawSub: unknown, rawPrefs: unknown, label: string): Promise<PushStatus> {
  const sub = parseSubscription(rawSub);
  const prefs = normalizePrefs(rawPrefs);
  const data = await readSubs();
  const now = new Date().toISOString();
  const i = data.subscriptions.findIndex((s) => s.endpoint === sub.endpoint);
  if (i >= 0) {
    data.subscriptions[i] = { ...data.subscriptions[i], keys: sub.keys, prefs, updated_at: now };
  } else {
    if (data.subscriptions.length >= MAX_DEVICES) throw new PushError(`通知を受け取れる端末は${MAX_DEVICES}台までです`);
    data.subscriptions.push({
      id: deviceId(sub.endpoint),
      ...sub,
      prefs,
      label: label.slice(0, 40),
      created_at: now,
      updated_at: now,
    });
  }
  await writeJson(SUBS_FILE, data);
  return getPushStatus(sub.endpoint);
}

export async function removeSubscription(endpoint: string): Promise<PushStatus> {
  const data = await readSubs();
  data.subscriptions = data.subscriptions.filter((s) => s.endpoint !== endpoint);
  await writeJson(SUBS_FILE, data);
  return getPushStatus();
}

/** テスト通知を送る（送信は notify.py が行う） */
export async function sendTest(endpoint: string): Promise<{ ok: boolean; message: string }> {
  const data = await readSubs();
  const mine = data.subscriptions.find((s) => s.endpoint === endpoint);
  if (!mine) return { ok: false, message: "この端末は登録されていません" };
  try {
    const { stdout } = await run("/bin/bash", [NOTIFY_RUNNER, "test", mine.id], {
      cwd: process.cwd(),
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
      timeout: 30_000,
    });
    return parseResult(stdout);
  } catch (e) {
    // 送れなかったときも notify.py は結果を1行出して終わる
    const out = (e as { stdout?: string }).stdout;
    if (out) return parseResult(out);
    return { ok: false, message: "通知を送る処理を起動できませんでした（Mac mini の Python を確認）" };
  }
}

function parseResult(stdout: string): { ok: boolean; message: string } {
  const line = stdout.trim().split(/\r?\n/).pop() ?? "";
  try {
    const r = JSON.parse(line) as { ok?: unknown; message?: unknown };
    return { ok: r.ok === true, message: typeof r.message === "string" ? r.message : "結果を読み取れませんでした" };
  } catch {
    return { ok: false, message: "結果を読み取れませんでした" };
  }
}
