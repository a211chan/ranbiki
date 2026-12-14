"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedsResponse } from "@/lib/types";
import { apiFetch } from "./connection";

type AddResult = { ok: true; title: string } | { ok: false; error: string };

/** 削除を確定するまでの猶予（この間は「元に戻す」で取り消せる） */
export const UNDO_MS = 5000;

const DEFAULT: FeedsResponse = { entries: [], max: 40, usingSample: false };

/**
 * 購読フィード（feeds.txt）の一覧・手動追加・削除。
 * 削除はすぐには送らず UNDO_MS 待ってから確定する（誤タップ対策）。
 * AppShell で持つので、シートを閉じても待ち中の削除はそのまま確定する
 */
export function useFeeds() {
  const [data, setData] = useState<FeedsResponse>(DEFAULT);
  const [loaded, setLoaded] = useState(false);
  /** 削除待ちの URL（一覧には「元に戻す」付きで残す） */
  const [pending, setPending] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  /** 読み込みに失敗したときは手元の一覧を残す（オフライン時に「消えた」ように見せない） */
  const reload = useCallback(async () => {
    try {
      const res = await apiFetch("/api/feeds", { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as Partial<FeedsResponse>;
      if (Array.isArray(j.entries)) {
        setData({ entries: j.entries, max: j.max ?? DEFAULT.max, usingSample: !!j.usingSample });
        setLoaded(true);
      }
    } catch {
      /* 接続が戻ったら読み直す */
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回読み込み
    void reload();
  }, [reload]);

  const add = useCallback(async (url: string, name = ""): Promise<AddResult> => {
    try {
      const res = await apiFetch("/api/feeds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, name, origin: "manual" }),
      });
      const j = (await res.json()) as Partial<FeedsResponse> & { added?: { title: string }; error?: string };
      if (!res.ok || !j.added || !Array.isArray(j.entries)) return { ok: false, error: j.error ?? `HTTP ${res.status}` };
      setData({ entries: j.entries, max: j.max ?? DEFAULT.max, usingSample: !!j.usingSample });
      return { ok: true, title: j.added.title };
    } catch {
      return { ok: false, error: "サーバーに接続できませんでした" };
    }
  }, []);

  const commitRemove = useCallback(
    async (url: string, keepalive = false) => {
      timers.current.delete(url);
      try {
        const res = await apiFetch("/api/feeds", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
          keepalive,
        });
        if (res.ok) {
          const j = (await res.json()) as FeedsResponse;
          setData({ entries: j.entries, max: j.max, usingSample: j.usingSample });
        } else {
          await reload();
        }
      } catch {
        /* 次回読み込み時にサーバーの状態へ戻る */
      } finally {
        setPending((p) => p.filter((u) => u !== url));
      }
    },
    [reload],
  );

  const remove = useCallback(
    (url: string) => {
      if (timers.current.has(url)) return;
      setPending((p) => [...p, url]);
      timers.current.set(
        url,
        setTimeout(() => void commitRemove(url), UNDO_MS),
      );
    },
    [commitRemove],
  );

  const undo = useCallback((url: string) => {
    const t = timers.current.get(url);
    if (t) clearTimeout(t);
    timers.current.delete(url);
    setPending((p) => p.filter((u) => u !== url));
  }, []);

  // アプリを閉じる・裏に回すときは、待ち中の削除をその場で確定する（keepalive で送り切る）
  useEffect(() => {
    const flush = () => {
      for (const [url, t] of timers.current) {
        clearTimeout(t);
        void commitRemove(url, true);
      }
    };
    const onVisibility = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [commitRemove]);

  /** 削除待ちを除いた件数（上限の表示に使う） */
  const count = data.entries.filter((e) => !pending.includes(e.url)).length;

  return { ...data, loaded, pending, count, add, remove, undo, reload };
}

export type Feeds = ReturnType<typeof useFeeds>;
