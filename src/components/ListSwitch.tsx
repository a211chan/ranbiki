"use client";

import { motion } from "framer-motion";
import { ListFilter, Rss, type LucideIcon } from "lucide-react";
import type { ListView } from "./Dock";

interface Props {
  view: ListView;
  onChange: (v: ListView) => void;
  /** フォロー中のサイトの数。読み込み前は null */
  siteCount: number | null;
}

/**
 * 一覧の切り替え。フィード（AIが選んだ記事）とフォロー（登録したサイトの新着）を左右に並べる。
 * すぐ下のカテゴリのタブと混同しないよう、下線ではなく枠の中を面が滑る形にし、名前の下に中身を書く
 */
export function ListSwitch({ view, onChange, siteCount }: Props) {
  const items: { key: ListView; label: string; note: string; icon: LucideIcon }[] = [
    { key: "feed", label: "フィード", note: "AIが選んだ記事", icon: ListFilter },
    { key: "reader", label: "フォロー", note: siteCount ? `登録した${siteCount}サイト` : "登録サイトの新着", icon: Rss },
  ];
  return (
    <div role="group" aria-label="一覧の種類" className="mt-3 mb-1 flex gap-1 rounded-xl border border-line bg-surface p-1">
      {items.map(({ key, label, note, icon: Icon }) => {
        const active = view === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={active}
            className={`relative flex min-h-13 flex-1 items-center justify-center gap-2.5 rounded-lg px-2 text-left transition-colors ${
              active ? "text-gold-200" : "text-zinc-300 hover:text-zinc-100"
            }`}
          >
            {active && (
              <motion.span
                aria-hidden
                layoutId="list-switch"
                className="absolute inset-0 rounded-lg border border-gold-300/50 bg-gold-300/10"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <Icon aria-hidden className="relative size-5 shrink-0" strokeWidth={1.75} />
            <span className="relative">
              <span className="block font-serif text-base leading-tight font-semibold">{label}</span>
              <span className="mt-0.5 block text-[11px] leading-tight text-zinc-400">{note}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
