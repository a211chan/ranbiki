"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { WatchSite } from "@/lib/types";
import { apiFetch } from "./connection";

type AddResult = { ok: true; site: WatchSite } | { ok: false; error: string };

export function useWatchlist() {
  const [sites, setSites] = useState<WatchSite[]>([]);

  /** 読み込みに失敗したときは手元の一覧を消さずに残す（オフライン時に「消えた」ように見せない） */
  const reload = useCallback(async () => {
    try {
      const res = await apiFetch("/api/watchlist", { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as { sites?: WatchSite[] };
      if (Array.isArray(j.sites)) setSites(j.sites);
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
      const res = await apiFetch("/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, name }),
      });
      const j = (await res.json()) as { sites?: WatchSite[]; added?: WatchSite; error?: string };
      if (!res.ok || !j.sites || !j.added) return { ok: false, error: j.error ?? `HTTP ${res.status}` };
      setSites(j.sites);
      return { ok: true, site: j.added };
    } catch {
      return { ok: false, error: "サーバーに接続できませんでした" };
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    setSites((prev) => prev.filter((s) => s.id !== id));
    try {
      const res = await apiFetch("/api/watchlist", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) setSites(((await res.json()) as { sites: WatchSite[] }).sites);
    } catch {
      /* 次回読み込み時にサーバーの状態へ戻る */
    }
  }, []);

  /** 新着の通知をサイトごとに切り替える。保存できなければ元の表示に戻す */
  const setNotify = useCallback(async (id: string, notify: boolean): Promise<boolean> => {
    const apply = (value: boolean) => setSites((prev) => prev.map((s) => (s.id === id ? { ...s, notify: value } : s)));
    apply(notify);
    try {
      const res = await apiFetch("/api/watchlist", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, notify }),
      });
      if (res.ok) return true;
    } catch {
      /* 下で元に戻す */
    }
    apply(!notify);
    return false;
  }, []);

  const feeds = useMemo(() => new Set(sites.map((s) => s.feed)), [sites]);

  return { sites, feeds, add, remove, setNotify, reload };
}

export type Watchlist = ReturnType<typeof useWatchlist>;
