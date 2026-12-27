"use client";

import { motion } from "framer-motion";
import { Bookmark, Clock } from "lucide-react";
import { useEffect, useRef } from "react";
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

/**
 * 横スクロールするピルの列で、選択中のピル（`data-active`）が隠れていたら見える位置まで寄せる。
 * スワイプで画面外のタブに移ったときに、どこを見ているか分かるようにする（縦にはスクロールしない）。
 */
export function useActiveChipIntoView(active: unknown) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const chip = nav?.querySelector<HTMLElement>("[data-active]");
    if (!nav || !chip) return;
    const margin = 16;
    const navBox = nav.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    const left = chipBox.left - navBox.left + nav.scrollLeft;
    const right = left + chipBox.width;
    if (left - margin < nav.scrollLeft) {
      nav.scrollTo({ left: Math.max(0, left - margin), behavior: "smooth" });
    } else if (right + margin > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: right + margin - nav.clientWidth, behavior: "smooth" });
    }
  }, [active]);
  return ref;
}

export function CategoryTabs({ tabs, active, onChange, counts }: Props) {
  const { meta } = useCategories();
  const label = (key: TabKey) => FIXED_LABELS[key] ?? meta(key).label;
  const navRef = useActiveChipIntoView(active);
  return (
    <nav
      ref={navRef}
      aria-label="カテゴリ"
      className="no-scrollbar -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4"
    >
      {tabs.map((key) => {
        const isActive = key === active;
        const count = counts?.[key];
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={isActive}
            data-active={isActive || undefined}
            className={`relative flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-medium transition-colors ${
              isActive ? "text-gold-300" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {isActive && <TabUnderline id="category-pill" />}
            {key === "saved" && <Bookmark className="size-3.5" />}
            {key === "later" && <Clock className="size-3.5" />}
            {label(key)}
            {count !== undefined && count > 0 && <span className="text-xs tabular-nums opacity-80">{count}</span>}
          </button>
        );
      })}
    </nav>
  );
}

/** 選択中のタブの下線。筆で引いたように両端を細くし、選んだタブへ滑って移る */
export function TabUnderline({ id }: { id: string }) {
  return (
    <motion.span
      aria-hidden
      layoutId={id}
      className="absolute inset-x-0 bottom-0 h-[3px] rounded-[100%_60%_0_0/100%_100%_0_0] bg-gold-300"
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
    />
  );
}
