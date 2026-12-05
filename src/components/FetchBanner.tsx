"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";

export type BannerState =
  | { kind: "running"; text: string }
  | { kind: "success"; text: string }
  | { kind: "error"; text: string }
  | null;

export function FetchBanner({ state, onClose }: { state: BannerState; onClose: () => void }) {
  return (
    <AnimatePresence>
      {state && (
        <motion.div
          key="fetch-banner"
          layout
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -8, height: 0 }}
          animate={{ opacity: 1, y: 0, height: "auto" }}
          exit={{ opacity: 0, y: -8, height: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 32 }}
          className="overflow-hidden"
        >
          <div
            className={`relative mb-3 flex items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 text-sm backdrop-blur-xl ${
              state.kind === "error"
                ? "border-amber-300/20 bg-amber-300/[0.07] text-amber-100"
                : state.kind === "success"
                  ? "border-emerald-300/20 bg-emerald-300/[0.07] text-emerald-100"
                  : "border-violet-300/20 bg-violet-300/[0.07] text-violet-100"
            }`}
          >
            {state.kind === "running" ? (
              <Loader2 className="size-4 shrink-0 animate-spin" />
            ) : state.kind === "success" ? (
              <CheckCircle2 className="size-4 shrink-0" />
            ) : (
              <AlertTriangle className="size-4 shrink-0" />
            )}
            <motion.span
              key={state.text}
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              className={`min-w-0 flex-1 ${state.kind === "running" ? "truncate" : "line-clamp-2"}`}
            >
              {state.text}
            </motion.span>
            {state.kind !== "running" && (
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="-mr-1 rounded-full p-1 opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            )}
            {state.kind === "running" && (
              <motion.span
                aria-hidden
                className="absolute bottom-0 left-0 h-0.5 w-1/3 rounded-full bg-gradient-to-r from-transparent via-violet-300 to-transparent"
                animate={{ x: ["-100%", "300%"] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
