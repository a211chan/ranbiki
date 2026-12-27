"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ListPlus, Loader2, RefreshCw, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ArtFiles } from "@/lib/art";
import { relativeTime } from "@/lib/format";
import { RELEASE } from "@/lib/release";
import type { Article, ArticlesFile, CategoryDef, FetchStatus } from "@/lib/types";
import { DistillCard } from "./DistillCard";
import { Dock, type DockView, type ListView, type View } from "./Dock";
import { Feed } from "./Feed";
import { FetchBanner, type BannerState } from "./FetchBanner";
import { ListSwitch } from "./ListSwitch";
import { RanbikiLogo, StillMark } from "./RanbikiLogo";
import { Reader } from "./Reader";
import { CategoryProvider } from "./CategoryContext";
import { TuneChat } from "./TuneChat";
import { describeProgress, useFetchJob, type FetchOutcome } from "./useFetchJob";
import { useDistillDrop } from "./useDistillDrop";
import { useSessionTracker } from "./useSessionTracker";
import { useTuneSession } from "./useTuneSession";
import { useUserState } from "./useUserState";
import { useWatchlist } from "./useWatchlist";
import { SettingsView } from "./SettingsView";
import { WatchlistSheet } from "./WatchlistSheet";
import { FeedsSheet } from "./FeedsSheet";
import { useFeeds } from "./useFeeds";
import { useSourceMove } from "./useSourceMove";
import { useProposals } from "./useProposals";
import { apiFetch, checkConnection, onReconnect, useOffline } from "./connection";

const VIEW_ORDER: readonly View[] = ["feed", "reader", "tune", "archive", "settings"];

const pageVariants = {
  enter: (dir: 1 | -1) => ({ opacity: 0, x: dir * 48 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: 1 | -1) => ({ opacity: 0, x: dir * -48 }),
};

const NO_CATEGORIES: CategoryDef[] = [];

/** 「12月26日 朝」。どの更新の記事を見ているかを示す */
function editionLabel(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  return `${d.getMonth() + 1}月${d.getDate()}日 ${h < 11 ? "朝" : h < 17 ? "昼" : "夜"}`;
}

export function AppShell({ art }: { art: ArtFiles }) {
  const [view, setViewState] = useState<View>("feed");
  // 画面切り替えの向き（右隣へ = 1）。スライドの向きに使う。
  // 画面は下のメニューのタップで切り替える（横スワイプは各画面のタブ切り替えに使う）
  const [direction, setDirection] = useState<1 | -1>(1);
  const setView = useCallback(
    (next: View) => {
      if (next === view) return;
      setDirection(VIEW_ORDER.indexOf(next) > VIEW_ORDER.indexOf(view) ? 1 : -1);
      setViewState(next);
    },
    [view],
  );
  // フォローの新着の通知（/#follow）から来たら、フォローを開く。開いたままの画面には sw.js が知らせる
  useEffect(() => {
    const go = (hash: unknown) => {
      if (hash === "#follow") setView("reader");
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "ranbiki-open") go(e.data.hash);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    if (window.location.hash === "#follow") {
      // 読み直したときに毎回フォローへ戻らないよう、URL からは消しておく
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      go("#follow");
    }
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, [setView]);
  // 「一覧」は、最後に見ていたほう（フィードかフォロー）に戻る。すでに一覧にいるときは先頭へ戻し、上の切り替えに届くようにする
  const [lastList, setLastList] = useState<ListView>("feed");
  if ((view === "feed" || view === "reader") && view !== lastList) setLastList(view);
  const onDock = (next: DockView) => {
    if (next !== "list") return setView(next);
    if (view !== lastList) return setView(lastList);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };
  const [data, setData] = useState<ArticlesFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BannerState>(null);
  const user = useUserState();
  const watchlist = useWatchlist();
  const feeds = useFeeds();
  const proposals = useProposals();
  // しばらく離れて戻ったら閲覧をやり直し、記事の見え方（保留・見送りなど）を取り直す
  const { refresh: refreshState } = user;
  const { drop, empty: noDrop, dismiss: dismissDrop, check: checkDrop, show: showDrop } = useDistillDrop();
  const onNewSession = useCallback(() => {
    void refreshState();
    void checkDrop();
  }, [refreshState, checkDrop]);
  const tracker = useSessionTracker(onNewSession);
  const onSeen = tracker.markSeen;
  const openDropOriginal = (a: Article) => {
    dismissDrop();
    tracker.markOpened(a.id);
    user.markOpened(a.id);
    user.recordClick(a.id);
  };
  const laterDrop = (a: Article) => {
    dismissDrop();
    if (!user.laterIds.has(a.id)) user.toggleLater(a);
  };
  const [watchOpen, setWatchOpen] = useState(false);
  const [feedsOpen, setFeedsOpen] = useState(false);

  const [readerItems, setReaderItems] = useState<Article[] | null>(null);
  const [readerError, setReaderError] = useState<string | null>(null);

  const loadReader = useCallback(async () => {
    try {
      const res = await apiFetch("/api/reader", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setReaderItems(((await res.json()) as { items: Article[] }).items);
      setReaderError(null);
    } catch {
      setReaderError("フォロー中のサイトの記事を読み込めませんでした");
    }
  }, []);

  const load = useCallback(async () => {
    void loadReader();
    try {
      const res = await apiFetch("/api/articles", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as ArticlesFile);
      setError(null);
    } catch {
      setError("記事を読み込めませんでした");
    }
  }, [loadReader]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回読み込み
    void load();
  }, [load]);

  // Mac mini に届かない間はキャッシュを表示し、つながり直したら最新を読み直す
  const offline = useOffline();
  const [checking, setChecking] = useState(false);
  const reloadWatchlist = watchlist.reload;
  useEffect(
    () =>
      onReconnect(() => {
        void load();
        void refreshState();
        void reloadWatchlist();
      }),
    [load, refreshState, reloadWatchlist],
  );
  const retryConnection = async () => {
    setChecking(true);
    await checkConnection();
    setChecking(false);
  };

  const onFinished = useCallback(
    (outcome: FetchOutcome, s: FetchStatus) => {
      if (outcome === "success") {
        setResult({ kind: "success", text: describeProgress(s.message) || "取得が完了しました" });
        void load();
      } else {
        setResult({ kind: "error", text: describeProgress(s.message) || "取得に失敗しました" });
      }
    },
    [load],
  );
  const job = useFetchJob(onFinished);

  // 自動更新（launchd）で記事が入れ替わったら、開いている画面にもすぐ反映する。
  // 画面が表に出ている間は1分ごと、裏から戻ったときは即座に確認する
  const generatedAt = data?.generated_at ?? null;
  const jobRunning = job.running;
  useEffect(() => {
    if (generatedAt === null) return;
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState !== "visible" || jobRunning) return;
      try {
        const s = (await (await apiFetch("/api/fetch", { cache: "no-store" })).json()) as FetchStatus;
        if (cancelled || !s.articlesGeneratedAt || s.articlesGeneratedAt === generatedAt) return;
        await load();
        if (!cancelled) setResult({ kind: "success", text: "新しい記事を反映しました" });
      } catch {
        /* つながらないときは次回に再確認 */
      }
    };
    const timer = setInterval(check, 60_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [generatedAt, jobRunning, load]);

  // 完了・失敗の表示は少し経ったら自動で消す
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), result.kind === "error" ? 10_000 : 5_000);
    return () => clearTimeout(t);
  }, [result]);

  const startFetch = () => {
    setResult(null);
    void job.start();
  };

  // 購読フィードとフォローの間で移したら両方の一覧を読み直し、シートを閉じたときに記事を取り直す（実行中なら次回の取得で反映）
  const reloadFeeds = feeds.reload;
  const reloadSources = useCallback(
    () => Promise.all([reloadFeeds(), reloadWatchlist()]),
    [reloadFeeds, reloadWatchlist],
  );
  const mover = useSourceMove({
    onMoved: reloadSources,
    onRefetch: () => {
      if (!job.running) startFetch();
    },
  });

  // 新しいカテゴリで記事を振り分け直す（実行中なら次回の取得で反映）
  const refetchForCategories = () => {
    if (!job.running) startFetch();
  };
  // チューニングの会話は画面を離れても続ける（返答待ちの間に移っても、返答と提案カードを残す）
  const tune = useTuneSession({ active: view === "tune", onCategoriesChanged: refetchForCategories });

  const banner: BannerState = job.running
    ? { kind: "running", text: describeProgress(job.status?.message ?? "") || "取得を開始しています…" }
    : result;

  // フォロー中のサイトの記事はフォロー画面で読むので、フィードからは外す（登録・解除は即座に反映）
  const feedData = useMemo<ArticlesFile | null>(
    () =>
      data && {
        ...data,
        articles: data.articles.filter((a) => !(a.feed ? watchlist.feeds.has(a.feed) : a.watched)),
      },
    [data, watchlist.feeds],
  );

  const openFeeds = () => {
    void proposals.reload();
    setFeedsOpen(true);
  };
  const fetchButton = (
    <IconButton label="ニュースを取得" onClick={startFetch} disabled={job.running}>
      {job.running ? <Loader2 className="size-5 animate-spin" /> : <RefreshCw className="size-5" />}
    </IconButton>
  );
  const inList = view === "feed" || view === "reader";

  return (
    <CategoryProvider categories={data?.categories ?? NO_CATEGORIES}>
      <div className="relative mx-auto min-h-dvh w-full max-w-xl overflow-x-clip px-4 pt-[env(safe-area-inset-top)] pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <header className="-mx-4 flex min-h-18 items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
          {view === "tune" ? (
            <div className="flex items-center gap-2.5">
              <StillMark className="size-10 shrink-0 text-gold-100" />
              <h1 className="font-serif text-lg leading-tight font-semibold text-gold-100">AIチューニング（調律）</h1>
            </div>
          ) : (
            <h1 aria-label={`Ranbiki 蘭引${view === "settings" ? " 設定" : view === "archive" ? " 書庫" : ""}`}>
              <RanbikiLogo screen={view === "settings" ? "設定" : view === "archive" ? "書庫" : undefined} />
            </h1>
          )}
          {inList ? (
            <div className="flex items-center gap-1">
              {generatedAt && (
                <span
                  title={`${relativeTime(generatedAt)}に蒸留`}
                  className="text-xs whitespace-nowrap text-zinc-400 tabular-nums"
                >
                  {editionLabel(generatedAt)}
                </span>
              )}
              {view === "reader" && (
                <IconButton label="フォローするサイトの管理" onClick={() => setWatchOpen(true)}>
                  <ListPlus className="size-5" />
                </IconButton>
              )}
              {fetchButton}
            </div>
          ) : (
            view === "settings" ? (
              <p className="shrink-0 text-[11px] text-zinc-400 tabular-nums">
                <span className="font-serif text-xs font-semibold text-gold-300">{RELEASE.name}</span> {RELEASE.version}
              </p>
            ) : view === "tune" ? (
              <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-raised px-2.5 py-1.5 text-[11px] text-zinc-200">
                <span aria-hidden className={`size-1.5 rounded-full ${offline ? "bg-shu-300" : "bg-emerald-400"}`} />
                Mac mini {offline ? "未接続" : "接続中"}
              </span>
            ) : null
          )}
        </header>

        {inList && (
          <ListSwitch view={view} onChange={setView} siteCount={watchlist.sites.length || null} />
        )}
        {!inList && <div className="h-4" />}

        <AnimatePresence>
          {offline && (
            <motion.div
              key="offline"
              role="alert"
              initial={{ opacity: 0, y: -8, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: -8, height: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="overflow-hidden"
            >
              <div className="mb-3 flex items-center gap-3 rounded-lg border border-shu-300/30 bg-shu-300/[0.07] px-4 py-3 text-sm text-shu-100">
                <WifiOff className="size-4 shrink-0" />
                <p className="min-w-0 flex-1 leading-snug">
                  Mac mini に接続できません
                  <span className="block text-xs text-shu-100/80">
                    Tailscale がオンか確認してください。いまは前回読み込んだ内容を表示しています。
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => void retryConnection()}
                  disabled={checking}
                  aria-label="接続を確認し直す"
                  className="shrink-0 rounded-full bg-white/10 p-2 transition-colors hover:bg-white/15 disabled:opacity-60"
                >
                  <RefreshCw className={`size-4 ${checking ? "animate-spin" : ""}`} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {view !== "tune" && <FetchBanner state={banner} onClose={() => setResult(null)} />}

        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.main
            key={view}
            custom={direction}
            variants={pageVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            {view === "feed" || view === "archive" ? (
              <Feed
                archive={view === "archive"}
                emptyArt={art["archive-empty"]}
                data={feedData}
                error={error}
                user={user}
                watchlist={watchlist}
                onSeen={onSeen}
                onOpened={tracker.markOpened}
              />
            ) : view === "reader" ? (
              <Reader
                items={readerItems}
                error={readerError}
                user={user}
                watchlist={watchlist}
                onSeen={onSeen}
                onOpened={tracker.markOpened}
                onManage={() => setWatchOpen(true)}
              />
            ) : view === "settings" ? (
              <SettingsView
                onFetchNow={startFetch}
                fetchRunning={job.running}
                onManageFollows={() => setWatchOpen(true)}
                proposalCount={proposals.pending.length}
                onManageFeeds={openFeeds}
              />
            ) : (
              <TuneChat
                session={tune}
                onFollowsChanged={watchlist.reload}
                feedCount={feeds.loaded ? feeds.count : null}
                onFeedsChanged={feeds.reload}
                proposalCount={proposals.pending.length}
                proposals={proposals}
                onManageFeeds={openFeeds}
                onCategoriesChanged={refetchForCategories}
              />
            )}
          </motion.main>
        </AnimatePresence>

        <Dock
          view={view}
          onChange={onDock}
          onDistill={() => void showDrop()}
          badges={{ tune: tune.unread || proposals.prefsPending.length > 0 }}
        />

        {(drop || noDrop) && (
          <DistillCard
            drop={drop}
            empty={noDrop}
            image={art["ranbiki-hero"]}
            later={!!drop && user.laterIds.has(drop.article.id)}
            onSkip={() => {
              dismissDrop();
              setView(lastList);
            }}
            onLater={laterDrop}
            onOpenOriginal={openDropOriginal}
          />
        )}

        <WatchlistSheet
          open={watchOpen}
          onClose={() => {
            setWatchOpen(false);
            mover.flush();
          }}
          watchlist={watchlist}
          mover={mover}
          onAdded={() => {
            // 登録したサイトの記事をすぐ取り込む（実行中なら次回の取得で反映）
            if (!job.running) startFetch();
          }}
        />

        <FeedsSheet
          open={feedsOpen}
          onClose={() => {
            setFeedsOpen(false);
            mover.flush();
          }}
          feeds={feeds}
          proposals={proposals}
          mover={mover}
          onFollowed={watchlist.reload}
        />
      </div>
    </CategoryProvider>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled}
      whileTap={{ scale: 0.92 }}
      aria-label={label}
      className="grid size-11 place-items-center rounded-lg text-zinc-300 transition-colors hover:text-zinc-50 disabled:opacity-60"
    >
      {children}
    </motion.button>
  );
}
