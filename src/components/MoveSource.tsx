"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowRight, Check, Loader2, Undo2 } from "lucide-react";
import type { SourceKind } from "@/lib/types";
import type { SourceMove } from "./useSourceMove";

const DEST: Record<SourceKind, { button: string; name: string; note: string }> = {
  follow: { button: "フォローへ", name: "フォロー", note: "これからは関心度に関係なく全件を取り込みます" },
  feed: { button: "購読へ", name: "購読フィード", note: "これからはAIが関心度で選んだ記事だけを出します" },
};

/** 一覧の行に置く「もう一方へ移す」ボタン */
export function MoveButton({
  feed,
  name,
  to,
  mover,
}: {
  feed: string;
  name: string;
  to: SourceKind;
  mover: SourceMove;
}) {
  const moving = mover.busy === feed;
  return (
    <button
      type="button"
      onClick={() => void mover.move(feed, to)}
      disabled={mover.busy !== null}
      aria-label={`${name} を${DEST[to].name}へ移す`}
      className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-2 text-xs font-medium text-gold-100 transition-colors hover:bg-gold-300/15 disabled:opacity-50"
    >
      {moving ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
      {DEST[to].button}
    </button>
  );
}

/** 移動の結果と「元に戻す」。一覧のどこまで送っていても見えるよう、シートの下端に留める */
export function MoveNotice({ mover }: { mover: SourceMove }) {
  const { result } = mover;
  return (
    <div aria-live="polite" className="pointer-events-none sticky bottom-0 z-10">
      <AnimatePresence>
        {result && (
          <motion.div
            key={result.ok ? `${result.feed}:${result.to}` : "error"}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="pointer-events-auto mt-3 flex items-center gap-3 rounded-lg border border-line bg-raised px-4 py-3"
          >
            {result.ok ? (
              <>
                <Check className="size-4 shrink-0 text-emerald-300" />
                <div className="min-w-0 flex-1 text-xs leading-relaxed">
                  <p className="text-zinc-100">
                    「{result.name}」を{DEST[result.to].name}へ移しました
                  </p>
                  <p className="text-zinc-400">{DEST[result.to].note}</p>
                </div>
                <button
                  type="button"
                  disabled={mover.busy !== null}
                  onClick={() => void mover.move(result.feed, result.to === "feed" ? "follow" : "feed")}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/15"
                >
                  <Undo2 className="size-3.5" />
                  元に戻す
                </button>
              </>
            ) : (
              <>
                <AlertTriangle className="size-4 shrink-0 text-shu-300" />
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-shu-100">{result.error}</p>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
