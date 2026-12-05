"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchStatus } from "@/lib/types";
import { apiFetch } from "./connection";

const POLL_MS = 1500;

/** バッチのログ行を画面向けの文言にする */
export function describeProgress(line: string): string {
  const gemini = line.match(/^\[gemini\]\s+\d+-(\d+)\s*\/\s*(\d+)/);
  if (gemini) return `AIが要約・採点中… ${gemini[1]}/${gemini[2]}`;
  const fetchLine = line.match(/^\[fetch\]\s+(\S+)/);
  if (fetchLine) {
    try {
      return `RSSを取得中… ${new URL(fetchLine[1]).hostname}`;
    } catch {
      return "RSSを取得中…";
    }
  }
  if (line.includes("GEMINI_API_KEY が未設定")) {
    return "GEMINI_API_KEY が未設定です。.env.local に設定すると取得できます。";
  }
  const done = line.match(/^\[done\]\s+(\d+)\s*件/);
  if (done) return `${done[1]}件の記事を蒸留しました`;
  return line.replace(/^\[\w+\]\s*/, "").replace(/^!\s*/, "");
}

export type FetchOutcome = "success" | "error" | "busy";

export function useFetchJob(onFinished: (outcome: FetchOutcome, status: FetchStatus) => void) {
  const [status, setStatus] = useState<FetchStatus | null>(null);
  const [starting, setStarting] = useState(false);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  const running = !!status?.running;

  // 起動時に一度だけ状態を確認（別タブや画面再読み込みで実行中だった場合に追従）
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/fetch", { cache: "no-store" })
      .then((r) => r.json())
      .then((s: FetchStatus) => !cancelled && s.running && setStatus(s))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 実行中はポーリングし、終わったら結果を通知
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const s = (await (await apiFetch("/api/fetch", { cache: "no-store" })).json()) as FetchStatus;
        if (cancelled) return;
        setStatus(s);
        if (!s.running) {
          onFinishedRef.current(s.exitCode === 0 ? "success" : s.exitCode === 3 ? "busy" : "error", s);
        }
      } catch {
        /* 一時的な通信失敗は次回に再試行 */
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running]);

  const start = useCallback(async () => {
    if (running || starting) return;
    setStarting(true);
    try {
      const res = await apiFetch("/api/fetch", { method: "POST" });
      const s = (await res.json()) as FetchStatus;
      setStatus(s);
    } catch {
      onFinishedRef.current("error", {
        running: false,
        startedAt: null,
        finishedAt: null,
        exitCode: -1,
        message: "サーバーに接続できませんでした",
        log: [],
      });
    } finally {
      setStarting(false);
    }
  }, [running, starting]);

  return { status, running: running || starting, start };
}
