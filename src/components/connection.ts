"use client";

import { useSyncExternalStore } from "react";

/**
 * Mac mini（サーバー）に届いているかどうか。
 * Tailscale が切れていると、Service Worker のキャッシュで画面だけは開けてしまうので、
 * 「届いていない」ことを明示するために使う。
 *
 * - apiFetch がネットワークエラーになった／Service Worker がキャッシュで代わりに返した → オフライン
 * - サーバーから実際に応答があった → オンライン
 * - オフラインの間は /api/health を定期的に確認し、戻ったら onReconnect の購読者に知らせる
 */
export const OFFLINE_HEADER = "x-ranbiki-offline";
const HEALTH_INTERVAL_MS = 10_000;
const HEALTH_TIMEOUT_MS = 5_000;

let offline = false;
const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function set(next: boolean) {
  if (offline === next) return;
  offline = next;
  listeners.forEach((l) => l());
  if (next) startChecking();
  else {
    stopChecking();
    reconnectListeners.forEach((l) => l());
  }
}

export async function checkConnection(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    const ok = res.ok && !res.headers.get(OFFLINE_HEADER);
    set(!ok);
    return ok;
  } catch {
    set(true);
    return false;
  }
}

function startChecking() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(() => void checkConnection(), HEALTH_INTERVAL_MS);
  window.addEventListener("online", onBrowserOnline);
  document.addEventListener("visibilitychange", onBrowserOnline);
}

function stopChecking() {
  if (timer) clearInterval(timer);
  timer = null;
  if (typeof window === "undefined") return;
  window.removeEventListener("online", onBrowserOnline);
  document.removeEventListener("visibilitychange", onBrowserOnline);
}

function onBrowserOnline() {
  if (document.visibilityState === "visible") void checkConnection();
}

/** fetch と同じ使い方で、サーバーに届いたかどうかを記録する */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    const res = await fetch(input, init);
    set(!!res.headers.get(OFFLINE_HEADER));
    return res;
  } catch (e) {
    // 中断（AbortError）は接続の問題ではない
    if (!(e instanceof DOMException && e.name === "AbortError")) set(true);
    throw e;
  }
}

/** 接続が戻ったときに呼ばれる。購読解除の関数を返す */
export function onReconnect(fn: () => void): () => void {
  reconnectListeners.add(fn);
  return () => reconnectListeners.delete(fn);
}

export function useOffline(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => offline,
    () => false,
  );
}
