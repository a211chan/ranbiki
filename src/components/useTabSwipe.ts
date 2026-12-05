"use client";

import { useRef, type TouchEvent } from "react";

interface Options<T> {
  order: readonly T[];
  current: T;
  onChange: (next: T, direction: 1 | -1) => void;
  /** シートを開いている間などは止める */
  disabled?: boolean;
}

/** これだけ横に動いたらタブを切り替える（px） */
const MIN_DISTANCE = 70;
/** 横の移動量が縦の何倍以上なら横スワイプとみなすか */
const DIRECTION_RATIO = 1.8;
const MAX_DURATION_MS = 700;
/** 画面端は OS の「戻る」ジェスチャーに譲る */
const EDGE_PX = 24;

/**
 * 一覧の上のタブ（フィードのカテゴリ、フォローのサイト）を横スワイプで切り替える。
 * 左へスワイプで右隣のタブ、右へスワイプで左隣のタブ。端のタブでは何もしない（ループしない）。
 * 縦スクロールは妨げず、指を離した時点で判定する（カードはドラッグに追従させない）。
 * 横スクロールする要素（タブのピルなど）・入力欄・ダイアログの中で始まった操作は無視する。
 */
export function useTabSwipe<T>({ order, current, onChange, disabled }: Options<T>) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  const onTouchStart = (e: TouchEvent) => {
    start.current = null;
    if (disabled || e.touches.length !== 1) return;
    // 記事詳細・設定などのシートを開いている間は切り替えない
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const touch = e.touches[0];
    if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-no-swipe], input, textarea, select, [role=dialog]")) return;
    if (scrollsHorizontally(target)) return;
    start.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  };

  const onTouchEnd = (e: TouchEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || disabled) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - s.x;
    const dy = touch.clientY - s.y;
    if (Date.now() - s.t > MAX_DURATION_MS) return;
    if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * DIRECTION_RATIO) return;
    const i = order.indexOf(current);
    if (i < 0) return;
    // 左へスワイプ → 右隣のタブ
    const direction: 1 | -1 = dx < 0 ? 1 : -1;
    const next = order[i + direction];
    if (next !== undefined) onChange(next, direction);
  };

  return { onTouchStart, onTouchEnd, onTouchCancel: () => (start.current = null) };
}

function scrollsHorizontally(el: HTMLElement | null): boolean {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflowX = getComputedStyle(node).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
  }
  return false;
}
