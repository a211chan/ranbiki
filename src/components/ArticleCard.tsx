"use client";

import { motion, type Variants } from "framer-motion";
import { Bookmark, Clock, Star } from "lucide-react";
import { useRef } from "react";
import { rgba } from "@/lib/categories";
import { useCategories } from "./CategoryContext";
import { relativeTime } from "@/lib/format";
import type { Article } from "@/lib/types";
import { useSeen } from "./useSeen";

export const cardVariants: Variants = {
  hidden: { opacity: 0, y: 24, scale: 0.96 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: "spring", stiffness: 260, damping: 24 },
  },
};

interface Props {
  article: Article;
  wide: boolean;
  /** 開いたことがある（訪問済みリンクのように、ほんの少しだけ控えめにする） */
  read: boolean;
  saved: boolean;
  watched?: boolean;
  later?: boolean;
  /** 画面に半分以上・1秒以上映ったとき */
  onSeen?: (article: Article) => void;
  onOpen: (article: Article) => void;
}

export function ArticleCard({
  article,
  wide,
  read,
  saved,
  watched = false,
  later = false,
  onSeen,
  onOpen,
}: Props) {
  const meta = useCategories().meta(article.category);
  const Icon = meta.icon;
  const ref = useRef<HTMLButtonElement>(null);
  useSeen(ref, onSeen && (() => onSeen(article)));

  // 未読を目立たせない: 開いたかどうかで見た目はほとんど変えない（タイトルの明るさだけ）
  return (
    <motion.div variants={cardVariants} layout className={wide ? "col-span-2" : ""}>
      <motion.button
          ref={ref}
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => onOpen(article)}
          className={`group relative flex h-full min-h-44 w-full flex-col overflow-hidden rounded-3xl bg-[var(--surface)] p-4 text-left ${
            wide ? "min-h-48" : ""
          }`}
          style={{
            // 面は落ち着いた灰紺で統一し、カテゴリ色は左上からごく薄くにじませるだけにする
            backgroundImage: `linear-gradient(150deg, ${rgba(meta.rgb, 0.07)} 0%, transparent 60%)`,
          }}
          aria-label={`${watched ? "フォロー中: " : ""}${later ? "あとで読む: " : ""}${saved ? "保存済み: " : ""}${article.title}`}
        >
          {/* カテゴリの透かしアイコン */}
          <Icon
            aria-hidden
            strokeWidth={1.25}
            className={`pointer-events-none absolute -right-4 -bottom-4 transition-transform duration-500 group-hover:scale-110 ${
              wide ? "size-36" : "size-28"
            }`}
            style={{ color: rgba(meta.rgb, 0.08) }}
          />

          <div className="relative flex items-center gap-2 text-[11px] font-medium">
            <span
              className="rounded-full px-2 py-0.5 font-bold text-zinc-950"
              style={{ background: rgba(meta.rgb, 1) }}
            >
              {meta.label}
            </span>
            {watched && (
              <span className="flex items-center gap-0.5 rounded-full bg-amber-200/15 px-1.5 py-0.5 text-amber-200">
                <Star aria-hidden className="size-3 fill-current" />
                フォロー
              </span>
            )}
            <span
              className="ml-auto flex items-center gap-1.5 font-bold tabular-nums"
              style={{ color: rgba(meta.rgb, 1) }}
            >
              {later && <Clock aria-hidden className="size-3.5 text-zinc-300" />}
              {saved && <Bookmark aria-hidden className="size-3.5 fill-current" style={{ color: rgba(meta.rgb, 1) }} />}
              {article.score}
            </span>
          </div>

          <h3
            className={`relative mt-3 font-semibold leading-snug ${read ? "text-zinc-300" : "text-zinc-50"} ${
              wide ? "line-clamp-3 text-lg" : "line-clamp-4 text-[15px]"
            }`}
          >
            {article.title}
          </h3>

          {wide && (
            <p className="relative mt-2 line-clamp-2 text-sm leading-relaxed text-zinc-300">
              {article.summary}
            </p>
          )}

          <div className="relative mt-auto truncate pt-3 text-[11px] text-zinc-400">
            {article.source}
            {article.published && <span> · {relativeTime(article.published)}</span>}
          </div>
        </motion.button>
    </motion.div>
  );
}
