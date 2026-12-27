import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR, readArticles, readPreferences, readReaderItems } from "./data";
import { drawnToday } from "./distill";
import { listFeeds } from "./feeds";
import { getFetchStatus } from "./fetchJob";
import { DEFAULT_MODEL } from "./gemini";
import type { GeminiTestResult, SheetSyncRun, ScheduleRun, ScheduleSlot, SettingsStatus } from "./types";
import { listWatchSites } from "./watchlist";

const run = promisify(execFile);
const ROOT = process.cwd();
/** APIキーの保存先（リポジトリ直下。Git管理外） */
const SECRETS_FILE = path.join(ROOT, [".env", "local"].join("."));
const SCHEDULE_FILE = path.join(DATA_DIR, "schedule.json");
const LOG_FILE = path.join(os.homedir(), "Library", "Logs", "ranbiki", "fetch.log");
const SCHEDULE_RUNNER = "scripts/run_schedule.sh";
const STARTED_AT = new Date().toISOString();

const KEY_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
const MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{2,63}$/;

export function currentModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------------ 自動更新

interface ScheduleFile {
  slots?: ScheduleSlot[];
  planned_by?: "ai" | "stats" | "default";
  planned_at?: string;
  summary?: string;
  sessions_used?: number;
  runs?: Record<string, Partial<Record<ScheduleSlot["name"], ScheduleRun>>>;
}

/** Mac mini のローカル日付（YYYY-MM-DD） */
function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function at(day: Date, hm: string): Date {
  const [h, m] = hm.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

function nextRun(slots: ScheduleSlot[], today: Partial<Record<string, ScheduleRun>>, now = new Date()) {
  const sorted = [...slots].sort((a, b) => a.time.localeCompare(b.time));
  const pending = sorted.find((s) => !today[s.name] && at(now, s.time) > now);
  if (pending) return { name: pending.name, at: at(now, pending.time).toISOString() };
  const first = sorted[0];
  if (!first) return null;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  return { name: first.name, at: at(tomorrow, first.time).toISOString() };
}

async function agentLoaded(): Promise<boolean | null> {
  if (process.platform !== "darwin" || !process.getuid) return null;
  try {
    await run("launchctl", ["print", `gui/${process.getuid()}/com.ranbiki.fetch`], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function replanSchedule(): Promise<void> {
  await run("/bin/bash", [SCHEDULE_RUNNER, "plan", "--force"], {
    cwd: ROOT,
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
    timeout: 90_000,
  });
}

// ------------------------------------------------------------------ 状態まとめ

async function tail(file: string, lines: number): Promise<string[]> {
  try {
    const stat = await fs.stat(file);
    const handle = await fs.open(file, "r");
    try {
      const size = Math.min(stat.size, 16_384);
      const buf = Buffer.alloc(size);
      await handle.read(buf, 0, size, stat.size - size);
      return buf.toString("utf8").split(/\r?\n/).filter(Boolean).slice(-lines);
    } finally {
      await handle.close();
    }
  } catch {
    return [];
  }
}

async function countFeeds(): Promise<number> {
  try {
    return (await listFeeds()).length;
  } catch {
    return 0;
  }
}

async function commit(): Promise<string | null> {
  try {
    return (await run("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, timeout: 3000 })).stdout.trim() || null;
  } catch {
    return null;
  }
}

async function builtAt(): Promise<string | null> {
  try {
    return (await fs.stat(path.join(ROOT, ".next", "BUILD_ID"))).mtime.toISOString();
  } catch {
    return null;
  }
}

async function secretsEditable(): Promise<boolean> {
  try {
    await fs.access(SECRETS_FILE, fs.constants.W_OK);
    return true;
  } catch {
    try {
      await fs.access(ROOT, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }
}

export async function getSettingsStatus(): Promise<SettingsStatus> {
  const [sched, loaded, articles, reader, sites, feeds, prefs, state, log, sha, built, editable, sync, map, distilledAt] =
    await Promise.all([
      readJson<ScheduleFile>(SCHEDULE_FILE, {}),
      agentLoaded(),
      readArticles(),
      readReaderItems(),
      listWatchSites(),
      countFeeds(),
      readPreferences(),
      readJson<{ sessions?: unknown[] }>(path.join(DATA_DIR, "user_state.json"), {}),
      tail(LOG_FILE, 30),
      commit(),
      builtAt(),
      secretsEditable(),
      readJson<{ last_run?: SheetSyncRun; synced?: Record<string, string> }>(path.join(DATA_DIR, "sync_state.json"), {}),
      readJson<{ categories?: Record<string, { tab?: string }> }>(path.join(DATA_DIR, "notebook_map.json"), {}),
      drawnToday(),
    ]);
  const slots = Array.isArray(sched.slots) ? sched.slots : [];
  const today = sched.runs?.[localDate(new Date())] ?? {};
  return {
    checkedAt: new Date().toISOString(),
    gemini: { configured: !!process.env.GEMINI_API_KEY?.trim(), model: currentModel(), editable },
    schedule: {
      agentLoaded: loaded,
      slots,
      plannedBy: sched.planned_by ?? null,
      plannedAt: sched.planned_at ?? null,
      summary: sched.summary ?? "",
      sessionsUsed: sched.sessions_used ?? 0,
      today,
      next: nextRun(slots, today),
    },
    data: {
      articles: articles.articles.length,
      isDummy: !!articles.is_dummy,
      generatedAt: articles.generated_at ?? null,
      readerItems: reader.length,
      follows: sites.length,
      feeds,
      preferencesChars: prefs.length,
      sessions: Array.isArray(state.sessions) ? state.sessions.length : 0,
      sheetSync: sync.last_run
        ? {
            at: String(sync.last_run.at),
            result: sync.last_run.result === "ok" ? "ok" : "error",
            sent: Number(sync.last_run.sent) || 0,
            message: String(sync.last_run.message ?? ""),
          }
        : null,
    },
    sheet: {
      configured: !!process.env.RANBIKI_SHEET_SYNC_URL?.trim() && !!process.env.RANBIKI_SHEET_SYNC_TOKEN?.trim(),
      time: process.env.RANBIKI_SHEET_SYNC_TIME?.trim() || "22:00",
      total: Object.keys(sync.synced ?? {}).length,
      tabs: Object.values(map.categories ?? {}).flatMap((c) => (c?.tab ? [c.tab] : [])),
    },
    distilledAt,
    fetch: getFetchStatus(),
    fetchLog: log,
    app: { commit: sha, builtAt: built, startedAt: STARTED_AT, node: process.version },
  };
}

// ------------------------------------------------------------------ Gemini

/** キーが使えるかを、モデル一覧の取得で確かめる（生成はしないので課金されない） */
export async function testGeminiKey(key: string, model = currentModel()): Promise<GeminiTestResult> {
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: "Google に接続できませんでした（Mac mini のネット接続を確認）" };
  }
  const latencyMs = Date.now() - started;
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    return { ok: false, message: "APIキーが無効です。Google AI Studio で発行したキーか確認してください", latencyMs };
  }
  if (!res.ok) return { ok: false, message: `Google がエラーを返しました（HTTP ${res.status}）`, latencyMs };

  const json = (await res.json()) as {
    models?: { name: string; supportedGenerationMethods?: string[] }[];
  };
  const models = (json.models ?? [])
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes("generateContent") &&
        /^models\/gemini-/.test(m.name) &&
        !/(embedding|image|tts|audio|live|vision)/.test(m.name),
    )
    .map((m) => m.name.replace(/^models\//, ""))
    .sort((a, b) => Number(b.includes("flash")) - Number(a.includes("flash")) || b.localeCompare(a));
  if (!models.includes(model)) {
    return {
      ok: false,
      message: `キーは有効ですが、モデル「${model}」は使えません。一覧から選んでください`,
      models,
      latencyMs,
    };
  }
  return { ok: true, message: `接続できました（${model}・${latencyMs}ms）`, models, latencyMs };
}

export class SettingsError extends Error {}

/**
 * 設定ファイルの GEMINI_API_KEY / GEMINI_MODEL を書き換え、稼働中のサーバーにも即座に反映する。
 * ほかの行はそのまま残す。キーは事前に testGeminiKey で確かめておくこと。
 */
export async function writeGeminiEnv(update: { key?: string; model?: string }): Promise<void> {
  if (update.key !== undefined && !KEY_PATTERN.test(update.key)) throw new SettingsError("APIキーの形式が正しくありません");
  if (update.model !== undefined && !MODEL_PATTERN.test(update.model)) throw new SettingsError("モデル名の形式が正しくありません");

  let lines: string[] = [];
  try {
    lines = (await fs.readFile(SECRETS_FILE, "utf8")).split(/\r?\n/);
  } catch {
    /* まだ無い */
  }
  const set = (name: string, value: string) => {
    const i = lines.findIndex((l) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(l));
    if (i >= 0) lines[i] = `${name}=${value}`;
    else lines.push(`${name}=${value}`);
  };
  if (update.key !== undefined) set("GEMINI_API_KEY", update.key);
  if (update.model !== undefined) set("GEMINI_MODEL", update.model);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

  const tmp = `${SECRETS_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, lines.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, SECRETS_FILE);
  await fs.chmod(SECRETS_FILE, 0o600);

  // Next.js は起動時にだけ設定ファイルを読むので、稼働中のプロセスにも反映する
  // （アプリから起動する取得バッチは process.env を引き継ぎ、launchd の自動更新はファイルを読む）
  if (update.key !== undefined) process.env.GEMINI_API_KEY = update.key;
  if (update.model !== undefined) process.env.GEMINI_MODEL = update.model;
}
