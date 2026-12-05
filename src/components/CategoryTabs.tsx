"use client";

import { motion } from "framer-motion";
import { Bookmark, Clock } from "lucide-react";
import type { Category } from "@/lib/types";
import { useCategories } from "./CategoryContext";

export type TabKey = "all" | "later" | "saved" | Category;

interface Props {
  tabs: TabKey[];
  active: TabKey;
  onChange: (key: TabKey) => void;
  counts?: Partial<Record<TabKey, number>>;
}

const FIXED_LABELS: Record<string, string> = { all: "すべて", saved: "保存", later: "あとで" };

export function CategoryTabs({ tabs, active, onChange, counts }: Props) {
  const { meta } = useCategories();
  const label = (key: TabKey) => FIXED_LABELS[key] ?? meta(key).label;
  return (
    <nav aria-label="カテゴリ" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {tabs.map((key) => {
        const isActive = key === active;
        const count = counts?.[key];
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={isActive}
            className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              isActive ? "text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="category-pill"
                className="absolute inset-0 rounded-full bg-white/90 shadow-[0_0_24px_rgb(167_139_250/0.35)]"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            {key === "saved" && <Bookmark className="relative z-10 size-3.5" />}
            {key === "later" && <Clock className="relative z-10 size-3.5" />}
            <span className="relative z-10">{label(key)}</span>
            {count !== undefined && count > 0 && (
              <span
                className={`relative z-10 min-w-5 rounded-full px-1.5 text-center text-[11px] tabular-nums ${
                  isActive ? "bg-zinc-950/10" : "bg-white/10"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
