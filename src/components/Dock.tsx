"use client";

import { motion } from "framer-motion";
import { Archive, Droplet, Newspaper, Settings, SlidersHorizontal, type LucideIcon } from "lucide-react";

/** 画面。フィードとフォローは、どちらも「一覧」の中で切り替える */
export type View = "feed" | "reader" | "tune" | "archive" | "settings";
export type ListView = Extract<View, "feed" | "reader">;
/** 下のメニューで選べる画面。「一覧」がどちらを開くかは呼び出し側が決める */
export type DockView = "list" | Exclude<View, ListView>;
type Item = "distill" | DockView;

const ITEMS: { key: Item; label: string; icon: LucideIcon }[] = [
  { key: "distill", label: "蒸留", icon: Droplet },
  { key: "list", label: "一覧", icon: Newspaper },
  { key: "tune", label: "調律", icon: SlidersHorizontal },
  { key: "archive", label: "書庫", icon: Archive },
  { key: "settings", label: "設定", icon: Settings },
];

interface Props {
  view: View;
  onChange: (v: DockView) => void;
  /** 「蒸留」: 今日の一滴を全画面で開く（画面は切り替えない） */
  onDistill: () => void;
  /** 印を出す画面（調律の返答が別の画面にいる間に届いた、など。記事の未読には使わない） */
  badges?: Partial<Record<DockView, boolean>>;
}

export function Dock({ view, onChange, onDistill, badges }: Props) {
  const current: Item = view === "feed" || view === "reader" ? "list" : view;
  return (
    <nav
      aria-label="メイン"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-xl">
        {ITEMS.map(({ key, label, icon: Icon }) => {
          const active = current === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => (key === "distill" ? onDistill() : onChange(key))}
              aria-current={active ? "page" : undefined}
              aria-haspopup={key === "distill" ? "dialog" : undefined}
              className={`relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? "text-gold-300" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="dock-active"
                  className="absolute inset-x-2 -top-px h-0.5 bg-gold-300"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative">
                <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                {key !== "distill" && badges?.[key] && !active && (
                  <span
                    aria-label="新しい返答"
                    className="absolute -top-0.5 -right-1 size-2 rounded-full bg-gold-300 ring-2 ring-surface"
                  />
                )}
              </span>
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
