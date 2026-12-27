"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

const PREFIX = "ranbiki:hint:";

/**
 * 横スワイプでタブを切り替えられることを、初めてその画面を開いたときに一度だけ伝える。
 * × で閉じるか、実際にスワイプで切り替えた時点で二度と出さない（端末ごとに localStorage へ記録）。
 */
export function useSwipeHint(id: string) {
  const key = PREFIX + id;
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 保存済みの表示状態を読む（SSR と食い違わないよう描画後に）
      setShow(localStorage.getItem(key) === null);
    } catch {
      /* プライベートモードなどで使えないときは出さない */
    }
  }, [key]);

  const dismiss = useCallback(() => {
    setShow(false);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* 記録できなくても表示だけ閉じる */
    }
  }, [key]);

  return { show, dismiss };
}

export function SwipeHint({
  show,
  onClose,
  note = "フィードとフォローは上で切り替え",
  children,
}: {
  show: boolean;
  onClose: () => void;
  note?: string;
  children: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          key="swipe-hint"
          role="note"
          initial={{ opacity: 0, y: -8, height: 0 }}
          animate={{ opacity: 1, y: 0, height: "auto" }}
          exit={{ opacity: 0, y: -8, height: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 32 }}
          className="overflow-hidden"
        >
          <div className="mb-3 flex items-center gap-3 rounded-lg border border-line bg-white/[0.05] px-4 py-3 text-sm text-zinc-200 ">
            <motion.span
              aria-hidden
              animate={{ x: [0, -4, 4, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" }}
              className="shrink-0 text-gold-200"
            >
              <ArrowLeftRight className="size-4" />
            </motion.span>
            <p className="min-w-0 flex-1 leading-snug">
              {children}
              <span className="block text-xs text-zinc-500">{note}</span>
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label="ヒントを閉じる"
              className="shrink-0 rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-200"
            >
              <X className="size-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
