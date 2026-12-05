"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Clock, History, Rss, Star } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";
import { rgba } from "@/lib/categories";
import { useCategories } from "./CategoryContext";
import { relativeTime } from "@/lib/format";
import type { Article } from "@/lib/types";
import { ArticleSheet } from "./ArticleSheet";
import { useActiveChipIntoView } from "./CategoryTabs";
import { SwipeHint, useSwipeHint } from "./SwipeHint";
import { useSeen } from "./useSeen";
import { useTabSwipe } from "./useTabSwipe";
import type { UserState } from "./useUserState";
import type { Watchlist } from "./useWatchlist";

interface Props {
  items: Article[] | null;
  error: string | null;
  user: UserState;
  watchlist: Watchlist;
  onSeen: (id: string, resurfaced: boolean) => void;
  onOpened: (id: string) => void;
  onManage: () => void;
}

const ALL = "__all__";
const LATER = "__later__";

/** 「今日」「昨日」「11月20日（金）」 */
function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "日付不明";
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diff < 0) return "これからの予定";
  if (diff === 0) return "今日";
  if (diff === 1) return "昨日";
  return d.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
}

/** サイトを切り替えた向き（右隣へ = 1）に一覧を少し滑らせる */
const listVariants = {
  hidden: (dir: 1 | -1) => ({ x: dir * 32 }),
  show: {
    x: 0,
    transition: {
      x: { type: "spring" as const, stiffness: 420, damping: 34 },
      staggerChildren: 0.03,
      delayChildren: 0.03,
    },
  },
  exit: (dir: 1 | -1) => ({ opacity: 0, x: dir * -32, transition: { duration: 0.12 } }),
};
const rowVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 28 } },
};

/**
 * フォロー中のサイトの RSS リーダー。関心度ではなく新しい順に、サイトごとに読める。
 * 未読の件数や印は出さない。眺めて開かなかった記事は自然に「目を通した」扱いになり、
 * 忙しいときに流れてしまった記事だけ、上部の「読みそびれたかも」にそっと戻ってくる。
 */
export function Reader({ items, error, user, watchlist, onSeen, onOpened, onManage }: Props) {
  const [site, setSite] = useState<string>(ALL);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selected, setSelected] = useState<Article | null>(null);
  // 開いた記事は、条件を切り替えるまで「読みそびれたかも」から消さない
  const [sticky, setSticky] = useState<Set<string>>(() => new Set());
  const { classes, readerResurface } = user.attention;

  // 登録解除したサイトの記事は、再読み込みを待たずに外す
  const all = useMemo(
    () => (items ?? []).filter((a) => a.feed && watchlist.feeds.has(a.feed)),
    [items, watchlist.feeds],
  );
  const byId = useMemo(() => new Map(all.map((a) => [a.id, a])), [all]);

  // あとで読む（フォロー中のサイトの分だけ。入れた順）
  const laterHere = useMemo(
    () => user.later.filter((a) => a.feed && watchlist.feeds.has(a.feed)),
    [user.later, watchlist.feeds],
  );

  const resurfaced = useMemo(
    () =>
      site === LATER
        ? []
        : readerResurface.flatMap((id) => {
            const a = byId.get(id);
            return a && (site === ALL || a.feed === site) && (!user.read.has(id) || sticky.has(id)) ? [a] : [];
          }),
    [site, readerResurface, byId, user.read, sticky],
  );
  const resurfacedIds = useMemo(() => new Set(resurfaced.map((a) => a.id)), [resurfaced]);

  const visible = useMemo(
    () =>
      site === LATER
        ? laterHere
        : all.filter((a) => (site === ALL || a.feed === site) && !resurfacedIds.has(a.id)),
    [all, laterHere, site, resurfacedIds],
  );

  /**
   * 「前回はここまで」の位置。閲覧開始時点でまだ一度も映っていなかった記事の後、
   * 前回までに目を通した記事の手前に、控えめな区切りを入れる（件数は出さない）。
   */
  const dividerAt = useMemo(() => {
    if (site === LATER) return -1;
    const i = visible.findIndex((a) => user.read.has(a.id) || (classes[a.id] ?? "new") !== "new");
    return i > 0 ? i : -1;
  }, [visible, site, classes, user.read]);

  const groups = useMemo(() => {
    const out: { label: string; items: { a: Article; divider: boolean }[] }[] = [];
    visible.forEach((a, i) => {
      const label = dayLabel(a.published);
      const row = { a, divider: i === dividerAt };
      if (out.at(-1)?.label === label) out.at(-1)!.items.push(row);
      else out.push({ label, items: [row] });
    });
    return out;
  }, [visible, dividerAt]);

  const chips = useMemo(
    () => [
      { key: ALL, label: "すべて" },
      { key: LATER, label: "あとで" },
      ...watchlist.sites.map((s) => ({ key: s.feed, label: s.name })),
    ],
    [watchlist.sites],
  );
  const chipKeys = useMemo(() => chips.map((c) => c.key), [chips]);

  const changeSite = (next: string, dir?: 1 | -1) => {
    if (next === site) return;
    setDirection(dir ?? (chipKeys.indexOf(next) > chipKeys.indexOf(site) ? 1 : -1));
    setSite(next);
    setSticky(new Set());
  };

  // 左右にスワイプでサイト（チップの並び順）を切り替える。初回だけヒントを出す
  const hint = useSwipeHint("reader-tab-swipe");
  const swipe = useTabSwipe({
    order: chipKeys,
    current: site,
    onChange: (key, dir) => {
      changeSite(key, dir);
      hint.dismiss();
    },
  });
  const navRef = useActiveChipIntoView(site);

  const open = (a: Article) => {
    setSelected(a);
    setSticky((s) => new Set(s).add(a.id));
    onOpened(a.id);
    user.markOpened(a.id);
  };

  const toggleWatch = async (a: Article): Promise<string | null> => {
    const s = watchlist.sites.find((x) => x.feed === a.feed);
    if (s) await watchlist.remove(s.id);
    return null;
  };

  if (!watchlist.sites.length) {
    return (
      <div className="flex flex-col items-center gap-4 px-6 py-24 text-center">
        <Rss className="size-10 text-zinc-600" strokeWidth={1.25} />
        <p className="text-sm leading-relaxed text-zinc-400">
          新着を必ずチェックしたいサイトを登録すると、
          <br />
          ここで RSS リーダーのように新しい順に読めます。
        </p>
        <button
          type="button"
          onClick={onManage}
          className="flex items-center gap-1.5 rounded-full bg-amber-200/90 px-5 py-2.5 text-sm font-semibold text-zinc-950"
        >
          <Star className="size-4" />
          サイトをフォロー
        </button>
      </div>
    );
  }

  const row = (a: Article, again = false) => (
    <ReaderRow
      key={a.id}
      article={a}
      opened={user.read.has(a.id)}
      showSite={site === ALL || site === LATER}
      later={user.laterIds.has(a.id)}
      onSeen={(id) => onSeen(id, again)}
      onOpen={open}
    />
  );

  return (
    <div {...swipe} className="min-h-[70dvh]">
      <div className="sticky top-0 z-20 -mx-4 bg-gradient-to-b from-[#09090D] via-[#09090D]/90 to-transparent px-4 pt-2 pb-3">
        <nav ref={navRef} aria-label="サイト" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {chips.map((c) => {
            const active = c.key === site;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => changeSite(c.key)}
                aria-pressed={active}
                data-active={active || undefined}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  active ? "text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="reader-pill"
                    className="absolute inset-0 rounded-full bg-amber-100/90 shadow-[0_0_24px_rgb(253_230_138/0.3)]"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
                {c.key === LATER && <Clock className="relative z-10 size-3.5" />}
                <span className="relative z-10 max-w-40 truncate">{c.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <SwipeHint show={hint.show && chips.length > 1} onClose={hint.dismiss}>
        左右にスワイプでサイトを切り替え
      </SwipeHint>

      {error ? (
        <p className="py-24 text-center text-sm text-zinc-500">{error}</p>
      ) : items === null ? (
        <div className="space-y-2" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      ) : visible.length === 0 && resurfaced.length === 0 ? (
        <p className="py-24 text-center text-sm text-zinc-500">
          {site === LATER
            ? "あとで読む記事はありません。記事を開いて「あとで読む」をタップすると入れられます。"
            : "まだ記事がありません。次回の取得で反映されます。"}
        </p>
      ) : (
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={site}
            custom={direction}
            variants={listVariants}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            {resurfaced.length > 0 && (
              <section className="mb-6">
                <motion.h2
                  variants={rowVariants}
                  className="mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold text-violet-200/80"
                >
                  <History className="size-3.5" />
                  読みそびれたかも
                </motion.h2>
                <ul className="space-y-2">{resurfaced.map((a) => row(a, true))}</ul>
              </section>
            )}
            {groups.map((g) => (
              <section key={g.label} className="mb-5">
                <motion.h2 variants={rowVariants} className="mb-2 px-1 text-xs font-semibold text-zinc-500">
                  {g.label}
                </motion.h2>
                <ul className="space-y-2">
                  {g.items.map(({ a, divider }) =>
                    divider ? (
                      <Fragment key={a.id}>
                        <motion.li
                          variants={rowVariants}
                          aria-label="ここから下は前回までに目を通した記事"
                          className="flex items-center gap-3 px-1 py-1.5 text-[11px] text-zinc-600"
                        >
                          <span className="h-px flex-1 bg-white/[0.06]" />
                          前回はここまで
                          <span className="h-px flex-1 bg-white/[0.06]" />
                        </motion.li>
                        {row(a)}
                      </Fragment>
                    ) : (
                      row(a)
                    ),
                  )}
                </ul>
              </section>
            ))}
          </motion.div>
        </AnimatePresence>
      )}

      <ArticleSheet
        article={selected}
        onClose={() => setSelected(null)}
        saved={!!selected && user.savedIds.has(selected.id)}
        onToggleSave={user.toggleSaved}
        onOpenOriginal={(a) => user.recordClick(a.id)}
        watched
        onToggleWatch={toggleWatch}
        later={!!selected && user.laterIds.has(selected.id)}
        onToggleLater={(a) => user.toggleLater(a)}
      />
    </div>
  );
}

function ReaderRow({
  article,
  opened,
  later,
  showSite,
  onSeen,
  onOpen,
}: {
  article: Article;
  /** 開いたことがある（タイトルの明るさだけ少し落とす） */
  opened: boolean;
  later: boolean;
  showSite: boolean;
  onSeen: (id: string) => void;
  onOpen: (a: Article) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useSeen(ref, () => onSeen(article.id));
  const meta = useCategories().meta(article.category);
  return (
    <motion.li variants={rowVariants} layout>
      <motion.button
        ref={ref}
        type="button"
        whileTap={{ scale: 0.98 }}
        onClick={() => onOpen(article)}
        aria-label={article.title}
        className="flex w-full flex-col rounded-2xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-left backdrop-blur-xl transition-colors hover:bg-white/[0.05]"
      >
        <span className="flex w-full items-center gap-2 text-[11px] text-zinc-500">
          {showSite && <span className="truncate text-zinc-400">{article.source}</span>}
          <span className="shrink-0">{relativeTime(article.published)}</span>
          {later && <Clock aria-hidden className="size-3 shrink-0 text-violet-200" />}
          <span
            className="ml-auto shrink-0 rounded-full px-1.5 py-0.5"
            style={{ background: rgba(meta.rgb, 0.12), color: rgba(meta.rgb, 0.85) }}
          >
            {meta.label}
          </span>
        </span>
        <span
          className={`mt-1 block text-[15px] font-semibold leading-snug ${opened ? "text-zinc-300" : "text-zinc-50"}`}
        >
          {article.title}
        </span>
        {article.summary && (
          <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-zinc-400">{article.summary}</span>
        )}
      </motion.button>
    </motion.li>
  );
}
