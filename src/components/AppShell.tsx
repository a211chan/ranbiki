"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Droplets, ListPlus, Loader2, RefreshCw, Settings, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { relativeTime } from "@/lib/format";
import type { Article, ArticlesFile, CategoryDef, FetchStatus } from "@/lib/types";
import { Dock, type View } from "./Dock";
import { Feed } from "./Feed";
import { FetchBanner, type BannerState } from "./FetchBanner";
import { RanbikiLogo } from "./RanbikiLogo";
import { Reader } from "./Reader";
import { CategoryProvider } from "./CategoryContext";
import { TuneChat } from "./TuneChat";
import { describeProgress, useFetchJob, type FetchOutcome } from "./useFetchJob";
import { useSessionTracker } from "./useSessionTracker";
import { useTuneSession } from "./useTuneSession";
import { useUserState } from "./useUserState";
import { useWatchlist } from "./useWatchlist";
import { SettingsSheet } from "./SettingsSheet";
import { WatchlistSheet } from "./WatchlistSheet";
import { FeedsSheet } from "./FeedsSheet";
import { useFeeds } from "./useFeeds";
import { useProposals } from "./useProposals";
import { apiFetch, checkConnection, onReconnect, useOffline } from "./connection";

const VIEW_ORDER: readonly View[] = ["feed", "reader", "tune"];

const pageVariants = {
  enter: (dir: 1 | -1) => ({ opacity: 0, x: dir * 48 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: 1 | -1) => ({ opacity: 0, x: dir * -48 }),
};

const NO_CATEGORIES: CategoryDef[] = [];

export function AppShell() {
  const [view, setViewState] = useState<View>("feed");
  // 画面切り替えの向き（右隣へ = 1）。スライドの向きに使う。
  // 画面はドックのタップで切り替える（横スワイプは各画面のタブ切り替えに使う）
  const [direction, setDirection] = useState<1 | -1>(1);
  const setView = useCallback(
    (next: View) => {
      if (next === view) return;
      setDirection(VIEW_ORDER.indexOf(next) > VIEW_ORDER.indexOf(view) ? 1 : -1);
      setViewState(next);
    },
    [view],
  );
  const [data, setData] = useState<ArticlesFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BannerState>(null);
  const user = useUserState();
  const watchlist = useWatchlist();
  const feeds = useFeeds();
  const proposals = useProposals();
  // しばらく離れて戻ったら閲覧をやり直し、記事の見え方（保留・見送りなど）を取り直す
  const tracker = useSessionTracker(user.refresh);
  const onSeen = tracker.markSeen;
  const [watchOpen, setWatchOpen] = useState(false);
  const [feedsOpen, setFeedsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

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
  const refreshUser = user.refresh;
  const reloadWatchlist = watchlist.reload;
  useEffect(
    () =>
      onReconnect(() => {
        void load();
        void refreshUser();
        void reloadWatchlist();
      }),
    [load, refreshUser, reloadWatchlist],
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

  const subtitle =
    view === "feed"
      ? feedData?.generated_at
        ? `${relativeTime(feedData.generated_at)}に蒸留 · ${feedData.articles.length}件`
        : "あなたのためのニュース蒸留器"
      : view === "reader"
        ? `フォロー中 ${watchlist.sites.length}サイト`
        : "嗜好をチューニング";

  return (
    <CategoryProvider categories={data?.categories ?? NO_CATEGORIES}>
      <div
        className="relative mx-auto min-h-dvh w-full max-w-xl overflow-x-clip px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-32"
      >
        <header className="flex items-end justify-between pb-3">
          <div>
            <h1 aria-label="Ranbiki 蘭引">
              <RanbikiLogo />
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {view === "reader" && (
              <motion.button
                type="button"
                onClick={() => setWatchOpen(true)}
                whileTap={{ scale: 0.94 }}
                aria-label="フォローするサイトの管理"
                className="relative rounded-full border border-amber-200/20 bg-amber-200/[0.07] p-2.5 text-amber-100 transition-colors hover:bg-amber-200/15"
              >
                <ListPlus className="size-4" />
              </motion.button>
            )}
            {view !== "tune" && (
              <motion.button
                type="button"
                onClick={startFetch}
                disabled={job.running}
                whileTap={{ scale: 0.94 }}
                aria-label="ニュースを取得"
                className="flex items-center gap-1.5 rounded-full border border-violet-300/20 bg-violet-300/10 px-4 py-2 text-sm font-medium text-violet-100 transition-colors hover:bg-violet-300/15 disabled:opacity-60"
              >
                {job.running ? <Loader2 className="size-4 animate-spin" /> : <Droplets className="size-4" />}
                {job.running ? "取得中" : "取得"}
              </motion.button>
            )}
            <motion.button
              type="button"
              onClick={() => setSettingsOpen(true)}
              whileTap={{ scale: 0.94 }}
              aria-label="設定"
              className="rounded-full border border-white/10 bg-white/[0.05] p-2.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-100"
            >
              <Settings className="size-4" />
            </motion.button>
          </div>
        </header>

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
              <div className="mb-3 flex items-center gap-3 rounded-2xl border border-sky-300/20 bg-sky-300/[0.07] px-4 py-3 text-sm text-sky-100 backdrop-blur-xl">
                <WifiOff className="size-4 shrink-0" />
                <p className="min-w-0 flex-1 leading-snug">
                  Mac mini に接続できません
                  <span className="block text-xs text-sky-100/60">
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
            {view === "feed" ? (
              <Feed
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
            ) : (
              <TuneChat
                session={tune}
                onFollowsChanged={watchlist.reload}
                feedCount={feeds.loaded ? feeds.count : null}
                onFeedsChanged={feeds.reload}
                proposalCount={proposals.pending.length}
                proposals={proposals}
                onManageFeeds={() => {
                  void proposals.reload();
                  setFeedsOpen(true);
                }}
                onCategoriesChanged={refetchForCategories}
              />
            )}
          </motion.main>
        </AnimatePresence>

        <Dock view={view} onChange={setView} badges={{ tune: tune.unread || proposals.prefsPending.length > 0 }} />

        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onFetchNow={startFetch}
          fetchRunning={job.running}
          onManageFollows={() => {
            setSettingsOpen(false);
            setWatchOpen(true);
          }}
          proposalCount={proposals.pending.length}
          onManageFeeds={() => {
            setSettingsOpen(false);
            void proposals.reload();
            setFeedsOpen(true);
          }}
        />

        <WatchlistSheet
          open={watchOpen}
          onClose={() => setWatchOpen(false)}
          watchlist={watchlist}
          onAdded={() => {
            // 登録したサイトの記事をすぐ取り込む（実行中なら次回の取得で反映）
            if (!job.running) startFetch();
          }}
        />

        <FeedsSheet
          open={feedsOpen}
          onClose={() => setFeedsOpen(false)}
          feeds={feeds}
          proposals={proposals}
          onFollowed={watchlist.reload}
        />
      </div>
    </CategoryProvider>
  );
}
