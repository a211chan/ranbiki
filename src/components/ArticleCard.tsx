"use client";

import { motion, type Variants } from "framer-motion";
import { Bookmark, Clock, ExternalLink, Star } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useCategories } from "./CategoryContext";
import { relativeTime } from "@/lib/format";
import { articleHook, type InterestTier } from "@/lib/interest";
import type { Article } from "@/lib/types";
import { CategoryPill } from "./CategoryPill";
import { HookNote } from "./HookNote";
import { ScoreStamp } from "./ScoreStamp";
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

/** 一覧のグリッド。大・小・1行は2列分、標準は1列分を使う */
export const CARD_GRID = "grid grid-flow-dense grid-cols-2 gap-3";

interface Props {
  article: Article;
  /** 関心度の段階（src/lib/interest.ts） */
  tier: InterestTier;
  /** 標準カードを、右側を空けないよう横いっぱいに広げる */
  full?: boolean;
  /** 開いたことがある（訪問済みリンクのように、ほんの少しだけ控えめにする） */
  read: boolean;
  saved: boolean;
  watched?: boolean;
  later?: boolean;
  /** 画面に半分以上・1秒以上映ったとき */
  onSeen?: (article: Article) => void;
  onOpen: (article: Article) => void;
  onToggleSave: (article: Article) => void;
  onOpenOriginal: (article: Article) => void;
}

/**
 * 記事カード。載せる情報と大きさは関心度の段階で変える。
 * カード全体が「開く」ボタンで、保存・元記事のボタンはその上に重ねる
 */
export function ArticleCard({
  article,
  tier,
  full = false,
  read,
  saved,
  watched = false,
  later = false,
  onSeen,
  onOpen,
  onToggleSave,
  onOpenOriginal,
}: Props) {
  const meta = useCategories().meta(article.category);
  const ref = useRef<HTMLDivElement>(null);
  useSeen(ref, onSeen && (() => onSeen(article)));

  // hook の無い記事: 標準は要約の冒頭で補い、大は要約をそのまま長めに出す（同じ文を二重に出さない）
  const hook = tier === "standard" ? articleHook(article) : tier === "feature" ? article.hook : "";
  // 未読を目立たせない: 開いたかどうかで見た目はほとんど変えない（タイトルの明るさだけ）
  const title = (className: string, clamp: string) => (
    <h3 className={`${read ? "text-zinc-300" : "text-zinc-50"} ${className}`}>
      <button
        type="button"
        onClick={() => onOpen(article)}
        aria-label={`${watched ? "フォロー中: " : ""}${later ? "あとで読む: " : ""}${saved ? "保存済み: " : ""}${article.title}`}
        className="w-full text-left after:absolute after:inset-0 after:rounded-xl"
      >
        {/* ボタン自体には行数の制限が効かないので、中の文字にかける */}
        <span className={clamp}>{article.title}</span>
      </button>
    </h3>
  );
  const marks = (
    <>
      {later && <Clock aria-hidden className="size-3.5 shrink-0 text-zinc-400" />}
      {watched && <Star aria-hidden className="size-3.5 shrink-0 fill-current text-gold-300" />}
    </>
  );
  const numeral = (className: string) => (
    <span className={`shrink-0 border-r border-line font-serif leading-none font-semibold tabular-nums ${className}`}>
      <span className="sr-only">関心度 </span>
      {article.score}
    </span>
  );
  const save = (label: boolean) => (
    <CardAction label={saved ? "保存を外す" : "保存"} pressed={saved} onClick={() => onToggleSave(article)}>
      <Bookmark aria-hidden className={`size-4 ${saved ? "fill-current" : ""}`} />
      {label && (saved ? "保存済み" : "保存")}
    </CardAction>
  );
  const original = (label: boolean) => (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => onOpenOriginal(article)}
      aria-label="元記事を開く"
      className="relative z-10 flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-zinc-100"
    >
      <ExternalLink aria-hidden className="size-4" />
      {label && "元記事"}
    </a>
  );
  const byline = (
    <>
      {article.source}
      {article.published && <span> · {relativeTime(article.published)}</span>}
    </>
  );

  return (
    <motion.div
      ref={ref}
      variants={cardVariants}
      layout
      whileTap={{ scale: 0.985 }}
      className={`relative ${tier === "standard" && !full ? "" : "col-span-2"} ${SHELL[tier]}`}
    >
      {tier === "feature" ? (
        <>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3 pt-1">
              {numeral("pr-3 text-[1.75rem] text-gold-300")}
              <CategoryPill meta={meta} />
              {marks}
            </div>
            <ScoreStamp score={article.score} />
          </div>
          {title("mt-3 font-serif text-xl leading-snug font-semibold", "line-clamp-3")}
          {hook && <HookNote className="mt-3">{hook}</HookNote>}
          <p className={`mt-3 text-sm leading-relaxed text-zinc-300 ${hook ? "line-clamp-2" : "line-clamp-4"}`}>
            {article.summary}
          </p>
          <div className="mt-2 -mb-2 flex items-center gap-4">
            {save(true)}
            {original(true)}
            <p className="ml-auto min-w-0 truncate text-[11px] text-zinc-500">{byline}</p>
          </div>
        </>
      ) : tier === "standard" ? (
        <>
          <div className="flex items-center gap-2">
            <CategoryPill meta={meta} />
            {marks}
            <span className="ml-auto">
              <ScoreStamp score={article.score} small />
            </span>
          </div>
          {title("mt-2.5 font-serif text-[15px] leading-snug font-semibold", "line-clamp-4")}
          <p className="mt-1.5 truncate text-[11px] text-zinc-500">{article.source}</p>
          {hook && <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-zinc-300">{hook}</p>}
          <div className="mt-auto -mb-2 -ml-3 flex items-center gap-1 pt-1">
            {save(false)}
            {original(false)}
          </div>
        </>
      ) : (
        <>
          {numeral(tier === "compact" ? "w-9 text-lg text-gold-300" : "w-9 text-sm text-zinc-500")}
          {tier === "compact" ? (
            <div className="min-w-0 flex-1 py-1">
              <CategoryPill meta={meta} />
              {title("mt-1 text-sm leading-snug font-medium", "line-clamp-2")}
            </div>
          ) : (
            title("min-w-0 flex-1 text-[13px]", "block truncate")
          )}
          {marks}
          {tier === "compact" && save(false)}
        </>
      )}
    </motion.div>
  );
}

/** 段階ごとの枠。大は琥珀の罫、標準と小は藍の細い罫、1行は下線だけ */
const SHELL = {
  feature: "rounded-xl border border-gold-500 bg-surface p-4",
  standard: "flex flex-col rounded-xl border border-line bg-surface p-3.5",
  compact: "flex min-h-14 items-center gap-2.5 rounded-xl border border-line bg-surface py-2 pr-1 pl-3.5",
  line: "flex min-h-11 items-center gap-2.5 border-b border-line px-3.5",
} satisfies Record<InterestTier, string>;

function CardAction({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      className={`relative z-10 flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 text-xs transition-colors ${
        pressed ? "text-gold-300" : "text-zinc-400 hover:text-zinc-100"
      }`}
    >
      {children}
    </button>
  );
}
