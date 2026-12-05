"use client";

import { motion } from "framer-motion";
import { MessageCircleHeart, Newspaper, Rss } from "lucide-react";

export type View = "feed" | "reader" | "tune";

const ITEMS: { key: View; label: string; icon: typeof Newspaper }[] = [
  { key: "feed", label: "フィード", icon: Newspaper },
  { key: "reader", label: "フォロー", icon: Rss },
  { key: "tune", label: "チューニング", icon: MessageCircleHeart },
];

interface Props {
  view: View;
  onChange: (v: View) => void;
}

export function Dock({ view, onChange }: Props) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <nav
        aria-label="メイン"
        className="pointer-events-auto flex w-full max-w-sm gap-1 rounded-full border border-white/10 bg-white/[0.06] p-1.5 shadow-[0_8px_40px_rgb(0_0_0/0.5)] backdrop-blur-2xl backdrop-saturate-150"
      >
        {ITEMS.map(({ key, label, icon: Icon }) => {
          const active = view === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[11px] font-medium transition-colors ${
                active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="dock-active"
                  className="absolute inset-0 rounded-full bg-gradient-to-br from-violet-400/30 to-sky-400/20 ring-1 ring-white/15"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <Icon className="relative size-[18px]" />
              <span className="relative">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
