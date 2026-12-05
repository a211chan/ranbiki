"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Article,
  LaterArticle,
  SavedArticle,
  UnreadClass,
  UserStateAction,
  UserStateResponse,
} from "@/lib/types";
import { apiFetch } from "./connection";

/** 記事ごとの見え方（未表示・保留・見送り）と出し直し候補。閲覧中に並びが動かないよう、閲覧の開始時にだけ取り直す */
export interface Attention {
  classes: Record<string, UnreadClass>;
  missed: string[];
  resurface: string[];
  readerResurface: string[];
}

/**
 * 既読（＝開いた記事）・保存・あとで読むの状態。操作は即座に画面へ反映し（楽観的更新）、
 * サーバー保存に失敗したらサーバー側の状態に戻す。
 */
export function useUserState() {
  const [read, setRead] = useState<Set<string>>(() => new Set());
  const [saved, setSaved] = useState<SavedArticle[]>([]);
  const [later, setLater] = useState<LaterArticle[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [attention, setAttention] = useState<Attention>({ classes: {}, missed: [], resurface: [], readerResurface: [] });
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  // 取り消し操作は少し後に呼ばれるので、最新の「あとで読む」を参照する
  const laterRef = useRef(later);
  useEffect(() => {
    laterRef.current = later;
  }, [later]);

  const apply = useCallback((s: UserStateResponse) => {
    setRead(new Set(s.read));
    setSaved(s.saved);
    setLater(s.later ?? []);
    setLoaded(true);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch("/api/state", { cache: "no-store" });
      if (!res.ok) return;
      const s = (await res.json()) as UserStateResponse;
      apply(s);
      setAttention({
        classes: s.classes,
        missed: s.missed,
        resurface: s.resurface,
        readerResurface: s.readerResurface ?? [],
      });
    } catch {
      /* オフライン時は手元の状態のまま */
    }
  }, [apply]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回読み込み
    void refresh();
  }, [refresh]);

  // 連続操作時、古いリクエストの応答で新しい楽観的更新を上書きしないよう最新の応答だけ反映する
  const seqRef = useRef(0);
  const send = useCallback(
    async (action: UserStateAction) => {
      const seq = ++seqRef.current;
      try {
        const res = await apiFetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as UserStateResponse;
        if (seq === seqRef.current) apply(body);
      } catch {
        if (seq === seqRef.current) void refresh();
      }
    },
    [apply, refresh],
  );

  /** 記事を開いたら既読にする（既読はユーザーが手で付けたり外したりしない） */
  const markOpened = useCallback(
    (id: string) => {
      if (readRef.current.has(id)) return;
      setRead((prev) => new Set(prev).add(id));
      setLater((prev) => prev.filter((l) => l.id !== id));
      void send({ action: "read", id });
    },
    [send],
  );

  /** あとで読むに入れる／外す。入れたら true を返す */
  const toggleLater = useCallback(
    (article: Article): boolean => {
      const isLater = laterRef.current.some((l) => l.id === article.id);
      if (isLater) {
        setLater((prev) => prev.filter((l) => l.id !== article.id));
        void send({ action: "unlater", id: article.id });
        return false;
      }
      setLater((prev) => [{ ...article, laterAt: new Date().toISOString() }, ...prev]);
      setRead((prev) => {
        if (!prev.has(article.id)) return prev;
        const next = new Set(prev);
        next.delete(article.id);
        return next;
      });
      void send({ action: "later", article });
      return true;
    },
    [send],
  );

  const toggleSaved = useCallback(
    (article: Article) => {
      const isSaved = saved.some((s) => s.id === article.id);
      setSaved((prev) =>
        isSaved
          ? prev.filter((s) => s.id !== article.id)
          : [{ ...article, savedAt: new Date().toISOString() }, ...prev],
      );
      void send(isSaved ? { action: "unsave", id: article.id } : { action: "save", article });
    },
    [saved, send],
  );

  /** 「元記事を読む」の記録（画面の状態は変わらないので応答は使わない） */
  const recordClick = useCallback((id: string) => {
    void apiFetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "click", id } satisfies UserStateAction),
      keepalive: true,
    }).catch(() => {});
  }, []);

  const savedIds = useMemo(() => new Set(saved.map((s) => s.id)), [saved]);
  const laterIds = useMemo(() => new Set(later.map((l) => l.id)), [later]);

  return {
    loaded,
    read,
    saved,
    savedIds,
    later,
    laterIds,
    attention,
    refresh,
    markOpened,
    toggleLater,
    toggleSaved,
    recordClick,
  };
}

export type UserState = ReturnType<typeof useUserState>;
