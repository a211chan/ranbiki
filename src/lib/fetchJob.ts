import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import type { FetchStatus } from "./types";

// .venv/bin/python を直接参照すると Turbopack がシンボリックリンクを辿ってビルドに
// 失敗するため、venv の選択はラッパースクリプトに任せる
const ROOT = process.cwd();
const RUNNER = "scripts/run_fetch.sh";
const TIMEOUT_MS = 10 * 60_000;
const MAX_LOG_LINES = 40;

interface JobState {
  child: ChildProcess | null;
  status: FetchStatus;
}

// 開発時のホットリロードでも状態を失わないよう globalThis に置く
const g = globalThis as typeof globalThis & { __ranbikiFetch?: JobState };
const state: JobState = (g.__ranbikiFetch ??= {
  child: null,
  status: { running: false, startedAt: null, finishedAt: null, exitCode: null, message: "", log: [] },
});

function snapshot(): FetchStatus {
  return { ...state.status, log: [...state.status.log] };
}

function pushLog(chunk: string) {
  const lines = chunk.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  if (!lines.length) return;
  const log = state.status.log;
  log.push(...lines);
  if (log.length > MAX_LOG_LINES) log.splice(0, log.length - MAX_LOG_LINES);
  state.status.message = lines[lines.length - 1];
}

export function getFetchStatus(): FetchStatus {
  return snapshot();
}

/** バッチを起動する。既に実行中なら何もせず現在の状態を返す。 */
export function startFetch(): { started: boolean; status: FetchStatus } {
  if (state.child) return { started: false, status: snapshot() };

  state.status = {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    message: "取得を開始しました",
    log: [],
  };

  const child = spawn("/bin/bash", [RUNNER], {
    cwd: ROOT,
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  state.child = child;

  child.stdout?.setEncoding("utf8").on("data", pushLog);
  child.stderr?.setEncoding("utf8").on("data", pushLog);

  const timer = setTimeout(() => {
    pushLog("タイムアウトのため中断しました");
    child.kill("SIGTERM");
  }, TIMEOUT_MS);

  const finish = (code: number | null) => {
    clearTimeout(timer);
    if (state.child !== child) return;
    state.child = null;
    state.status.running = false;
    state.status.finishedAt = new Date().toISOString();
    state.status.exitCode = code ?? -1;
  };
  child.on("error", (err) => {
    pushLog(`起動に失敗しました: ${err.message}`);
    finish(-1);
  });
  child.on("close", finish);

  return { started: true, status: snapshot() };
}
