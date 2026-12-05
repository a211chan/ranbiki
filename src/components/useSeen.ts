"use client";

import { useEffect, useRef, type RefObject } from "react";

const VISIBLE_RATIO = 0.5;
const DWELL_MS = 1000;

/** 要素が半分以上・1秒以上画面に映ったら一度だけ onSeen を呼ぶ */
export function useSeen(ref: RefObject<Element | null>, onSeen: (() => void) | undefined) {
  const cb = useRef(onSeen);
  useEffect(() => {
    cb.current = onSeen;
  }, [onSeen]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !cb.current || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (done) return;
        if (entry.isIntersecting && entry.intersectionRatio >= VISIBLE_RATIO) {
          timer ??= setTimeout(() => {
            timer = null;
            if (document.visibilityState !== "visible") return;
            done = true;
            cb.current?.();
            io.disconnect();
          }, DWELL_MS);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: [0, VISIBLE_RATIO, 1] },
    );
    io.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      io.disconnect();
    };
  }, [ref]);
}
