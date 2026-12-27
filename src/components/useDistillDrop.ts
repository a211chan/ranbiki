"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DistillDrop } from "@/lib/types";

const DISMISSED_KEY = "ranbiki:distill:dismissed";
/** これより返事が遅いときは、読み始めたところに割り込まないよう今回は出さない */
const TOO_LATE_MS = 4000;

function dismissedDate(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/**
 * 起動時に「蒸留の一滴」を見せる。閉じたら、その日はもう出さない。
 * 記事の読み込みとは別に取りに行き、失敗・遅延・操作を始めた後は何も出さない（一覧の表示を待たせない）。
 * 閉じた記録はサーバーに残し、届かなかったときのために端末にも日付を残す。
 */
export function useDistillDrop() {
  const [drop, setDrop] = useState<DistillDrop | null>(null);
  /** 下のメニューから開いたが、見せる一滴が無い（理由の文） */
  const [empty, setEmpty] = useState<string | null>(null);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    let touched = false;
    const onTouch = () => {
      touched = true;
    };
    window.addEventListener("pointerdown", onTouch, { once: true });
    window.addEventListener("keydown", onTouch, { once: true });
    try {
      const res = await fetch("/api/distill", { cache: "no-store", signal: AbortSignal.timeout(TOO_LATE_MS) });
      if (!res.ok) return;
      const next = ((await res.json()) as { drop: DistillDrop | null }).drop;
      if (!next || touched || document.visibilityState !== "visible" || dismissedDate() === next.date) return;
      setDrop(next);
    } catch {
      /* つながらない・遅いときは出さない（次の起動で出る） */
    } finally {
      window.removeEventListener("pointerdown", onTouch);
      window.removeEventListener("keydown", onTouch);
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 起動時の確認
    void check();
  }, [check]);

  /** 下のメニューの「蒸留」から見直す。閉じた後でも開ける */
  const show = useCallback(async () => {
    try {
      const res = await fetch("/api/distill?again=1", { cache: "no-store", signal: AbortSignal.timeout(TOO_LATE_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const next = ((await res.json()) as { drop: DistillDrop | null }).drop;
      if (next) setDrop(next);
      else setEmpty("今日の一滴はまだありません。次の更新が終わると、1本選ばれます。");
    } catch {
      setEmpty("今日の一滴を読み込めませんでした。Mac mini に接続できているか確認してください。");
    }
  }, []);

  const dismiss = useCallback(() => {
    setEmpty(null);
    if (!drop) return;
    setDrop(null);
    try {
      localStorage.setItem(DISMISSED_KEY, drop.date);
    } catch {
      /* 端末に残せなくても、サーバー側の記録で再表示を防ぐ */
    }
    void fetch("/api/distill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: drop.date, dismissed: true }),
      keepalive: true,
    }).catch(() => {});
  }, [drop]);

  return { drop, empty, dismiss, check, show };
}
