"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Bookmark, Clock, Eye, Inbox } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { interestTier } from "@/lib/interest";
import type { Article, ArticlesFile } from "@/lib/types";
import { useCategories } from "./CategoryContext";
import { ArticleCard, CARD_GRID, cardVariants } from "./ArticleCard";
import { ArticleSheet } from "./ArticleSheet";
import { CategoryTabs, type TabKey } from "./CategoryTabs";
import { SwipeHint, useSwipeHint } from "./SwipeHint";
import { useTabSwipe } from "./useTabSwipe";
import type { UserState } from "./useUserState";
import type { Watchlist } from "./useWatchlist";

interface Props {
  /** 書庫: 保存と「あとで読む」だけを見せる */
  archive?: boolean;
  /** 書庫が空のときの挿絵（public/art/archive-empty） */
  emptyArt?: string;
  data: ArticlesFile | null;
  error: string | null;
  user: UserState;
  watchlist: Watchlist;
  onSeen: (id: string, resurfaced: boolean) => void;
  onOpened: (id: string) => void;
}

/** タブを切り替えた向き（右隣へ = 1）に一覧を少し滑らせる */
const containerVariants = {
  hidden: (dir: 1 | -1) => ({ x: dir * 32 }),
  show: {
    x: 0,
    transition: {
      x: { type: "spring" as const, stiffness: 420, damping: 34 },
      staggerChildren: 0.05,
      delayChildren: 0.05,
    },
  },
  exit: (dir: 1 | -1) => ({ opacity: 0, x: dir * -32, transition: { duration: 0.12 } }),
};

export function Feed({ archive = false, emptyArt, data, error, user, watchlist, onSeen, onOpened }: Props) {
  const [tab, setTab] = useState<TabKey>(archive ? "later" : "all");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selected, setSelected] = useState<Article | null>(null);
  // 開いた記事は、タブを切り替えるまで元の場所に残す（開いた瞬間に一覧から消えないように）
  const [sticky, setSticky] = useState<Set<string>>(() => new Set());

  const articles = useMemo(() => data?.articles ?? [], [data]);
  const byId = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles]);
  const { classes, missed, resurface } = user.attention;

  // 登録・解除を即座に反映するため、記事の watched フラグより現在の登録状況を優先する
  const isWatched = useCallback(
    (a: Article) => (a.feed ? watchlist.feeds.has(a.feed) : !!a.watched),
    [watchlist.feeds],
  );
  const keep = useCallback((a: Article) => !user.read.has(a.id) || sticky.has(a.id), [user.read, sticky]);

  // 「すべて」タブの上部セクション
  const sections = useMemo(() => {
    if (tab !== "all") return null;
    const used = new Set<string>();
    const take = (list: Article[]) => {
      const out = list.filter((a) => !used.has(a.id) && keep(a) && (!user.savedIds.has(a.id) || sticky.has(a.id)));
      out.forEach((a) => used.add(a.id));
      return out;
    };
    const missedList = take(missed.flatMap((id) => byId.get(id) ?? []));
    const later = take(resurface.flatMap((id) => byId.get(id) ?? []));
    // 保存した記事は書庫で見られるので、トップからは外す（開いて保存した記事はタブを切り替えるまで残す）
    const rest = articles.filter((a) => !used.has(a.id) && (!user.savedIds.has(a.id) || sticky.has(a.id)));
    // 見送った記事は既読にせず、下にまとめる（並びは閲覧開始時点で固定）
    const skipped = rest.filter((a) => classes[a.id] === "skipped" && !user.read.has(a.id));
    const skippedIds = new Set(skipped.map((a) => a.id));
    return { missed: missedList, later, main: rest.filter((a) => !skippedIds.has(a.id)), skipped };
  }, [tab, classes, missed, resurface, byId, articles, keep, user.read, user.savedIds, sticky]);

  // タブはカテゴリ定義の並び。定義に無いカテゴリ（変更直後の古い記事）は後ろにまとめる
  const { order } = useCategories();
  const tabs = useMemo<TabKey[]>(() => {
    if (archive) return ["later", "saved"];
    const present = new Set(articles.map((a) => a.category));
    const known = order.filter((c) => present.has(c));
    const unknown = [...present].filter((c) => !order.includes(c));
    return ["all", ...known, ...unknown];
  }, [archive, articles, order]);

  const visible = useMemo<Article[]>(() => {
    if (tab === "all") return [];
    if (tab === "saved") return user.saved;
    if (tab === "later") return user.later;
    return articles.filter((a) => a.category === tab);
  }, [articles, tab, user.saved, user.later]);

  const changeTab = (key: TabKey, dir?: 1 | -1) => {
    if (key === tab) return;
    setDirection(dir ?? (tabs.indexOf(key) > tabs.indexOf(tab) ? 1 : -1));
    setTab(key);
    setSticky(new Set());
  };

  // 左右にスワイプでカテゴリ（タブの並び順）を切り替える。初回だけヒントを出す
  const hint = useSwipeHint(archive ? "archive-tab-swipe" : "feed-tab-swipe");
  const swipe = useTabSwipe({
    order: tabs,
    current: tab,
    onChange: (key, dir) => {
      changeTab(key, dir);
      hint.dismiss();
    },
  });

  const open = (a: Article) => {
    setSelected(a);
    setSticky((s) => new Set(s).add(a.id));
    onOpened(a.id);
    user.markOpened(a.id);
  };

  const toggleWatch = async (a: Article): Promise<string | null> => {
    if (!a.feed) return null;
    const site = watchlist.sites.find((s) => s.feed === a.feed);
    if (site) {
      await watchlist.remove(site.id);
      return null;
    }
    const res = await watchlist.add(a.feed, a.source);
    return res.ok ? null : res.error;
  };

  // カードから保存した記事も、タブを切り替えるまでその場に残す
  const toggleSave = (a: Article) => {
    setSticky((s) => new Set(s).add(a.id));
    user.toggleSaved(a);
  };
  const openOriginal = (a: Article) => {
    setSticky((s) => new Set(s).add(a.id));
    onOpened(a.id);
    user.markOpened(a.id);
    user.recordClick(a.id);
  };

  const card = (a: Article, opts: { full?: boolean; small?: boolean; resurfaced?: boolean } = {}) => (
    <ArticleCard
      key={a.id}
      article={a}
      tier={opts.small && a.score >= 40 ? "compact" : interestTier(a.score)}
      full={opts.full}
      onToggleSave={toggleSave}
      onOpenOriginal={openOriginal}
      read={user.read.has(a.id)}
      saved={user.savedIds.has(a.id)}
      watched={isWatched(a)}
      onSeen={(x) => onSeen(x.id, !!opts.resurfaced)}
      later={user.laterIds.has(a.id)}
      onOpen={open}
    />
  );

  /** 標準（1列）が奇数のときは、最後の1枚を2列に広げて右側を空けない */
  const grid = (list: Article[], opts: { small?: boolean; resurfaced?: boolean } = {}) => {
    const singles = opts.small ? [] : list.filter((a) => interestTier(a.score) === "standard");
    const wide = singles.length % 2 ? singles[singles.length - 1] : null;
    return <div className={CARD_GRID}>{list.map((a) => card(a, { ...opts, full: a === wide }))}</div>;
  };

  const isEmpty = sections
    ? !sections.missed.length && !sections.later.length && !sections.main.length && !sections.skipped.length
    : visible.length === 0;
  const hasTopSections = !!sections && sections.missed.length + sections.later.length > 0;

  return (
    <div {...swipe} className="min-h-[70dvh]">
      <div className="sticky top-0 z-20 -mx-4 mb-4 bg-ink px-4 pt-[env(safe-area-inset-top)]">
        <CategoryTabs
          tabs={tabs}
          active={tab}
          onChange={changeTab}
          counts={{ later: user.later.length, saved: user.saved.length }}
        />
      </div>

      <SwipeHint
        show={hint.show && tabs.length > 1}
        onClose={hint.dismiss}
        note={archive ? "画面の切り替えは下のメニューをタップ" : undefined}
      >
        {archive ? "左右にスワイプで切り替え" : "左右にスワイプでカテゴリを切り替え"}
      </SwipeHint>

      {data?.is_dummy && !archive && (
        <p className="mb-3 rounded-lg border border-gold-200/10 bg-gold-200/5 px-4 py-2 text-xs text-gold-100/70">
          ダミーデータを表示中です。右上の取得ボタンを押すと実際の記事に置き換わります（GEMINI_API_KEY が必要）。
        </p>
      )}

      {error && !archive ? (
        <EmptyState icon={<Inbox className="size-10" strokeWidth={1.25} />} message={error} />
      ) : !data && !archive ? (
        <SkeletonGrid />
      ) : isEmpty ? (
        <EmptyState
          icon={
            tab === "later" ? (
              <Clock className="size-10" strokeWidth={1.25} />
            ) : tab === "saved" ? (
              <Bookmark className="size-10" strokeWidth={1.25} />
            ) : (
              <Inbox className="size-10" strokeWidth={1.25} />
            )
          }
          image={archive ? emptyArt : undefined}
          message={
            tab === "saved"
              ? "保存した記事はまだありません。記事のカードや詳細で「保存」をタップすると入ります。"
              : tab === "later"
                ? "あとで読む記事はありません。記事を開いて「あとで読む」をタップすると入れられます。"
                : "記事がありません"
          }
        />
      ) : (
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={tab}
            custom={direction}
            className="space-y-3"
            variants={containerVariants}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            {sections ? (
              <>
                {sections.missed.length > 0 && (
                  <>
                    <SectionLabel icon={<Eye className="size-3.5" />} tone="gold">
                      見逃していた記事
                    </SectionLabel>
                    {grid(sections.missed)}
                  </>
                )}
                {sections.later.length > 0 && (
                  <>
                    <SectionLabel icon={<Clock className="size-3.5" />} tone="gold">
                      もう一度どう？
                    </SectionLabel>
                    {grid(sections.later, { resurfaced: true })}
                  </>
                )}
                {hasTopSections && sections.main.length > 0 && <SectionLabel>すべての記事</SectionLabel>}
                {sections.main.length > 0 && grid(sections.main)}
                {sections.skipped.length > 0 && (
                  <>
                    <SectionLabel>見送った記事（タイトルを見て開かなかったもの）</SectionLabel>
                    {/* 見送った記事は、関心度が高くても大きくは出さない */}
                    {grid(sections.skipped, { small: true })}
                  </>
                )}
              </>
            ) : (
              grid(visible)
            )}
          </motion.div>
        </AnimatePresence>
      )}

      <ArticleSheet
        article={selected}
        onClose={() => setSelected(null)}
        saved={!!selected && user.savedIds.has(selected.id)}
        onToggleSave={user.toggleSaved}
        onOpenOriginal={(a) => user.recordClick(a.id)}
        watched={!!selected && isWatched(selected)}
        onToggleWatch={toggleWatch}
        later={!!selected && user.laterIds.has(selected.id)}
        onToggleLater={(a) => user.toggleLater(a)}
      />
    </div>
  );
}

function SectionLabel({
  children,
  icon,
  tone = "zinc",
}: {
  children: ReactNode;
  icon?: ReactNode;
  tone?: "gold" | "zinc";
}) {
  return (
    <motion.h2
      variants={cardVariants}
      className={`mt-1 flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide ${
        tone === "gold" ? "text-gold-200" : "text-zinc-400"
      }`}
    >
      {icon}
      {children}
    </motion.h2>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-2 gap-3" aria-hidden>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className={`h-44 animate-pulse rounded-xl bg-white/[0.04] ${i === 0 ? "col-span-2" : ""}`}
        />
      ))}
    </div>
  );
}

function EmptyState({ icon, image, message }: { icon: ReactNode; image?: string; message: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-24 text-center text-zinc-400">
      {image && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- 端末に1枚だけ置く小さな挿絵。変換サーバーを通さない
        <img src={image} alt="" width={160} height={160} className="still-image size-40 opacity-75" onError={() => setFailed(true)} />
      ) : (
        icon
      )}
      <p className="text-sm">{message}</p>
    </div>
  );
}
