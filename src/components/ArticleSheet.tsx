"use client";

import { AnimatePresence, motion, useDragControls, type DragControls, type PanInfo } from "framer-motion";
import { Bookmark, Clock, ExternalLink, Star, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useCategories } from "./CategoryContext";
import { CategoryPill } from "./CategoryPill";
import { HookNote } from "./HookNote";
import { ScoreStamp } from "./ScoreStamp";
import { relativeTime } from "@/lib/format";
import type { Article } from "@/lib/types";

interface Actions {
  saved: boolean;
  onToggleSave: (article: Article) => void;
  onOpenOriginal: (article: Article) => void;
  watched: boolean;
  later: boolean;
  onToggleLater: (article: Article) => void;
  /** フォローの登録／解除。失敗時はエラーメッセージを返す */
  onToggleWatch: (article: Article) => Promise<string | null>;
}

interface Props extends Actions {
  article: Article | null;
  onClose: () => void;
}

export function ArticleSheet({ article, onClose, ...actions }: Props) {
  const dragControls = useDragControls();
  useEffect(() => {
    if (!article) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [article, onClose]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 600) onClose();
  };

  return (
    <AnimatePresence>
      {article && (
        <>
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            // 閉じるアニメーション中に背後のタブ等へのタップを吸わないようにする
            exit={{ opacity: 0, pointerEvents: "none" }}
            onClick={onClose}
          />
          <motion.div
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-xl overflow-hidden rounded-t-2xl border border-line bg-surface "
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={onDragEnd}
          >
            <SheetBody article={article} onClose={onClose} dragControls={dragControls} {...actions} />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function SheetBody({
  article,
  onClose,
  dragControls,
  saved,
  onToggleSave,
  onOpenOriginal,
  watched,
  onToggleWatch,
  later,
  onToggleLater,
}: Actions & {
  article: Article;
  onClose: () => void;
  dragControls: DragControls;
}) {
  const meta = useCategories().meta(article.category);
  const [watchBusy, setWatchBusy] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  const toggleWatch = async () => {
    setWatchBusy(true);
    setWatchError(null);
    setWatchError(await onToggleWatch(article));
    setWatchBusy(false);
  };

  return (
    <div className="relative">
      <div
        className="relative flex cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing"
        onPointerDown={(e) => dragControls.start(e)}
      >
        <span className="h-1.5 w-10 rounded-full bg-white/20" />
      </div>

      <div className="relative max-h-[calc(88dvh-2rem)] overflow-y-auto overscroll-contain px-6 pt-0 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2 text-xs">
          <CategoryPill meta={meta} />
          <span className="text-zinc-400">
            {article.source}
            {article.published && ` · ${relativeTime(article.published)}`}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="ml-auto rounded-full bg-white/5 p-2 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <motion.h2
          id="sheet-title"
          className="mt-4 font-serif text-xl font-semibold leading-snug text-zinc-50"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 }}
        >
          {article.title}
        </motion.h2>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.14 }}
        >
          <div className="mt-5 flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/5">
              <motion.div
                className="h-full rounded-full bg-gold-300"
                initial={{ width: 0 }}
                animate={{ width: `${article.score}%` }}
                transition={{ delay: 0.2, duration: 0.7, ease: "easeOut" }}
              />
            </div>
            <ScoreStamp score={article.score} />
          </div>
          {article.reason && <p className="mt-2 text-xs text-zinc-400">{article.reason}</p>}
          {!!article.boost && (
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
              <span className="tabular-nums">
                AI {article.ai_score ?? article.score - article.boost}
                <span className={article.boost > 0 ? "text-emerald-300/80" : "text-shu-300/80"}>
                  {" "}
                  {article.boost > 0 ? "+" : "−"}
                  {Math.abs(article.boost)}
                </span>{" "}
                行動補正
              </span>
              {article.boost_reason && <span className="text-zinc-600">（{article.boost_reason}）</span>}
            </p>
          )}

          {article.hook && <HookNote className="mt-5">{article.hook}</HookNote>}
          <p className="mt-5 text-[15px] leading-relaxed text-zinc-200">{article.summary}</p>

          <div className="mt-8 flex gap-3">
            <motion.button
              type="button"
              onClick={() => onToggleSave(article)}
              whileTap={{ scale: 0.92 }}
              aria-pressed={saved}
              className={`flex items-center justify-center gap-2 rounded-lg border px-5 py-3.5 text-sm font-semibold transition-colors ${
                saved ? "border-gold-300/60 bg-gold-300/15 text-gold-200" : "border-line text-zinc-200"
              }`}
            >
              <motion.span
                key={saved ? "on" : "off"}
                initial={{ scale: 0.4, rotate: -20 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 18 }}
              >
                <Bookmark className={`size-4 ${saved ? "fill-current" : ""}`} />
              </motion.span>
              {saved ? "保存済み" : "保存"}
            </motion.button>
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpenOriginal(article)}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gold-400 py-3.5 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90"
            >
              元記事を読む
              <ExternalLink className="size-4" />
            </a>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-1">
            <button
              type="button"
              onClick={() => onToggleLater(article)}
              aria-pressed={later}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors ${
                later ? "text-gold-200 hover:text-gold-100" : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Clock className="size-3.5" />
              {later ? "あとで読むから外す" : "あとで読む"}
            </button>
            {article.feed && (
              <button
                type="button"
                onClick={() => void toggleWatch()}
                disabled={watchBusy}
                aria-pressed={watched}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors disabled:opacity-50 ${
                  watched ? "text-gold-200 hover:text-gold-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Star className={`size-3.5 ${watched ? "fill-current" : ""}`} />
                {watched ? `「${article.source}」のフォローを外す` : `「${article.source}」をフォロー`}
              </button>
            )}
          </div>
          {watchError && <p className="mt-2 text-center text-xs text-shu-200/90">{watchError}</p>}
        </motion.div>
      </div>
    </div>
  );
}
