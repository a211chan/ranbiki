"use client";

import { useCallback, useEffect, useRef } from "react";
import type { UserStateAction } from "@/lib/types";
import { apiFetch } from "./connection";

/** これ以上アプリから離れていたら、戻ったときに別の閲覧（セッション）として扱う */
const NEW_SESSION_AFTER_MS = 5 * 60_000;
const FLUSH_INTERVAL_MS = 30_000;
/** 1秒あたりこれ以上のカードが映ったら流し見とみなす */
const SKIM_CARDS_PER_SEC = 1.2;
const SKIM_MIN_SEEN = 6;

interface Session {
  id: string;
  start: string;
  activeMs: number;
  visibleSince: number | null;
  seen: Set<string>;
  opened: Set<string>;
  resurfaced: Set<string>;
  dirty: boolean;
}

function newSession(): Session {
  return {
    id:
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
    start: new Date().toISOString(),
    activeMs: 0,
    visibleSince: document.visibilityState === "visible" ? Date.now() : null,
    seen: new Set(),
    opened: new Set(),
    resurfaced: new Set(),
    dirty: false,
  };
}

/**
 * 閲覧の記録。どのカードが画面に映ったか・開いたか・どれくらい見ていたかを
 * まとめてサーバーへ送る（保留・見送りの判定と興味分析に使う）。
 * onNewSession は、しばらく離れてから戻ってきたとき（記事の見え方を取り直す合図）に呼ばれる。
 */
export function useSessionTracker(onNewSession: () => void) {
  const ref = useRef<Session | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const onNewSessionRef = useRef(onNewSession);
  useEffect(() => {
    onNewSessionRef.current = onNewSession;
  }, [onNewSession]);

  const flush = useCallback((keepalive = false) => {
    const s = ref.current;
    if (!s || !s.dirty) return;
    const activeMs = s.activeMs + (s.visibleSince ? Date.now() - s.visibleSince : 0);
    const skim = s.seen.size >= SKIM_MIN_SEEN && s.seen.size / Math.max(1, activeMs / 1000) > SKIM_CARDS_PER_SEC;
    const body: UserStateAction = {
      action: "session",
      session: {
        id: s.id,
        start: s.start,
        durationMs: Math.round(activeMs),
        seen: [...s.seen],
        opened: [...s.opened],
        resurfaced: [...s.resurfaced],
        skim,
      },
    };
    s.dirty = false;
    void apiFetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    }).catch(() => {
      s.dirty = true; // 次回まとめて再送
    });
  }, []);

  useEffect(() => {
    ref.current = newSession();

    const onVisibility = () => {
      const s = ref.current!;
      if (document.visibilityState === "hidden") {
        if (s.visibleSince) s.activeMs += Date.now() - s.visibleSince;
        s.visibleSince = null;
        hiddenAt.current = Date.now();
        flush(true);
      } else {
        const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
        if (away > NEW_SESSION_AFTER_MS) {
          ref.current = newSession();
          onNewSessionRef.current();
        } else {
          s.visibleSince = Date.now();
        }
      }
    };
    const onPageHide = () => flush(true);
    const timer = setInterval(() => flush(), FLUSH_INTERVAL_MS);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      flush(true);
    };
  }, [flush]);

  const markSeen = useCallback((id: string, resurfaced = false) => {
    const s = ref.current;
    if (!s) return;
    if (!s.seen.has(id) || (resurfaced && !s.resurfaced.has(id))) s.dirty = true;
    s.seen.add(id);
    if (resurfaced) s.resurfaced.add(id);
  }, []);

  const markOpened = useCallback((id: string) => {
    const s = ref.current;
    if (!s) return;
    if (!s.opened.has(id)) s.dirty = true;
    s.seen.add(id);
    s.opened.add(id);
  }, []);

  return { markSeen, markOpened };
}

export type SessionTracker = ReturnType<typeof useSessionTracker>;
