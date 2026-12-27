"use client";

import { useCallback, useRef, useState } from "react";
import type { SourceKind } from "@/lib/types";
import { apiFetch } from "./connection";

export type MoveResult =
  | { ok: true; feed: string; name: string; to: SourceKind }
  | { ok: false; error: string };

interface Options {
  /** 移したあと、購読フィードとフォローの一覧を読み直す */
  onMoved: () => Promise<unknown>;
  /** 記事を取り直す */
  onRefetch: () => void;
}

/**
 * 購読フィードとフォローの間の移動。
 * 記事の取り直しは1件ごとではなく、シートを閉じたとき（flush）に1回だけ行う。
 * 続けて何件移しても取得は1回で済み、「元に戻す」で差し引きゼロなら取得しない
 */
export function useSourceMove({ onMoved, onRefetch }: Options) {
  /** 移動中のフィードURL */
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<MoveResult | null>(null);
  const changed = useRef(new Set<string>());

  const move = useCallback(
    async (feed: string, to: SourceKind) => {
      setBusy(feed);
      setResult(null);
      try {
        const res = await apiFetch("/api/sources/move", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feed, to }),
        });
        const j = (await res.json()) as { name?: string; error?: string };
        if (!res.ok) {
          setResult({ ok: false, error: j.error ?? `HTTP ${res.status}` });
          return;
        }
        if (!changed.current.delete(feed)) changed.current.add(feed);
        await onMoved();
        setResult({ ok: true, feed, name: j.name ?? "", to });
      } catch {
        setResult({ ok: false, error: "サーバーに接続できませんでした" });
      } finally {
        setBusy(null);
      }
    },
    [onMoved],
  );

  /** シートを閉じたとき: 結果の表示を消し、移したものがあれば記事を取り直す */
  const flush = useCallback(() => {
    setResult(null);
    if (changed.current.size === 0) return;
    changed.current.clear();
    onRefetch();
  }, [onRefetch]);

  return { busy, result, move, flush };
}

export type SourceMove = ReturnType<typeof useSourceMove>;
