"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Eye,
  LayoutGrid,
  Loader2,
  Rss,
  SendHorizontal,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { rgba, toMeta } from "@/lib/categories";
import { PREFERENCES_LIMIT } from "@/lib/limits";
import type { FeedSuggestion, RejectedSuggestion, TuneResponse } from "@/lib/types";
import { apiFetch } from "./connection";
import type { TuneSession } from "./useTuneSession";
import { PreferencesProposals } from "./PreferencesProposals";
import type { Proposals } from "./useProposals";

const SUGGESTIONS = [
  "最近はローカルLLMに興味がある",
  "ガジェット記事は減らしてほしい",
  "映像配信の障害事例をもっと読みたい",
];

const SOFT_LIMIT = PREFERENCES_LIMIT;

export function TuneChat({
  session,
  onFollowsChanged,
  onCategoriesChanged,
  feedCount,
  proposalCount = 0,
  proposals,
  onFeedsChanged,
  onManageFeeds,
}: {
  /** 会話（AppShell で持ち、画面を離れても続く） */
  session: TuneSession;
  onFollowsChanged?: () => void;
  /** 購読フィードの件数（読み込み前は null） */
  feedCount?: number | null;
  /** 外部AIからの保留中の提案の数 */
  proposalCount?: number;
  /** 外部AIからの提案（プロファイル改善案のカードに使う） */
  proposals?: Proposals;
  /** 提案カードから購読フィードに追加した */
  onFeedsChanged?: () => void;
  /** 購読フィードの一覧シートを開く */
  onManageFeeds?: () => void;
  /** カテゴリが変わった（記事を振り分け直す取得を始める） */
  onCategoriesChanged?: () => void;
}) {
  const { messages, sending, prefs, offline, markAdded } = session;
  const [input, setInput] = useState("");
  const [showPrefs, setShowPrefs] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  function send(text: string) {
    if (!text.trim() || sending) return;
    setInput("");
    void session.send(text);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  return (
    <div className="flex min-h-[calc(100dvh-12rem)] flex-col">
      {onManageFeeds && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={onManageFeeds}
            className="flex items-center gap-1.5 rounded-full border border-sky-300/15 bg-sky-300/[0.06] px-3.5 py-1.5 text-xs text-sky-100 transition-colors hover:bg-sky-300/10"
          >
            <Rss className="size-3.5 text-sky-300" />
            購読中 {feedCount ?? "…"}件
            {proposalCount > 0 && (
              <span className="rounded-full bg-amber-300/90 px-1.5 text-[10px] font-semibold text-zinc-950">
                提案 {proposalCount}
              </span>
            )}
          </button>
        </div>
      )}
      {/* 現在のプロファイル */}
      <section className="rounded-3xl border border-violet-300/15 bg-gradient-to-br from-violet-300/10 to-sky-300/5 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => setShowPrefs((v) => !v)}
          aria-expanded={showPrefs}
          className="flex w-full items-center gap-2 px-5 py-4 text-left"
        >
          <Sparkles className="size-4 text-violet-300" />
          <span className="text-sm font-semibold text-zinc-100">現在の嗜好プロファイル</span>
          <span
            className={`ml-auto text-xs tabular-nums ${prefs.length > SOFT_LIMIT ? "text-amber-300" : "text-zinc-500"}`}
          >
            {prefs.trim().length}/{SOFT_LIMIT}
          </span>
          <motion.span animate={{ rotate: showPrefs ? 180 : 0 }}>
            <ChevronDown className="size-4 text-zinc-400" />
          </motion.span>
        </button>
        <AnimatePresence initial={false}>
          {showPrefs && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 32 }}
              className="overflow-hidden"
            >
              <pre className="whitespace-pre-wrap px-5 pb-5 font-sans text-[13px] leading-relaxed text-zinc-300">
                {prefs || "（未設定）"}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
      {proposals && (
        <PreferencesProposals proposals={proposals} current={prefs} onChanged={() => void session.reloadPrefs()} />
      )}

      {/* 会話 */}
      <div className="flex flex-1 flex-col gap-3 py-5">
        {messages.length === 0 && (
          <div className="mt-6 text-center">
            <p className="text-sm text-zinc-400">
              興味の変化を話しかけると、
              <br />
              AIがプロファイルを書き換えます。
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs text-zinc-300 transition-colors hover:bg-white/[0.08]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        <AnimatePresence initial={false}>
          {messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              className={`flex max-w-[85%] flex-col gap-2 ${m.role === "user" ? "self-end" : "self-start"}`}
            >
              <div
                className={`whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "rounded-br-lg bg-gradient-to-br from-violet-400/35 to-sky-400/25 text-white"
                    : "rounded-bl-lg border border-white/10 bg-white/[0.05] text-zinc-200"
                }`}
              >
                {m.content}
              </div>
              {m.categoryChange && <CategoryChangeNote change={m.categoryChange} />}
              {m.suggestions?.map((s) => (
                <SuggestionCard
                  key={s.feed}
                  suggestion={s}
                  onAdded={(added) => {
                    markAdded(i, s.feed, added);
                    if (added.to === "feed") onFeedsChanged?.();
                  }}
                  onFollowed={onFollowsChanged}
                  onCategoryAdded={onCategoriesChanged}
                />
              ))}
              {m.rejected && <RejectedNote rejected={m.rejected} onManageFeeds={onManageFeeds} />}
            </motion.div>
          ))}
        </AnimatePresence>
        {sending && (
          <div className="flex items-center gap-2 self-start px-2 text-xs text-zinc-400">
            <Loader2 className="size-3.5 animate-spin" /> プロファイルを調整中…
          </div>
        )}
        {offline && (
          <p className="text-center text-[11px] text-zinc-500">GEMINI_API_KEY 未設定のためオフラインモードで動作中</p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* 入力欄（ドックの上に固定） */}
      <form
        onSubmit={onSubmit}
        className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 mt-auto flex items-end gap-2 rounded-[1.75rem] border border-white/10 bg-[#2e3039]/80 p-2 shadow-[0_8px_32px_rgb(0_0_0/0.4)] backdrop-blur-2xl"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={1}
          maxLength={1000}
          placeholder="例：最近はAIエージェントの記事を多めに"
          aria-label="嗜好チューニングのメッセージ"
          className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />
        <motion.button
          type="submit"
          whileTap={{ scale: 0.9 }}
          disabled={!input.trim() || sending}
          aria-label="送信"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-400 to-sky-400 text-zinc-950 transition-opacity disabled:opacity-30"
        >
          <SendHorizontal className="size-[18px]" />
        </motion.button>
      </form>
    </div>
  );
}

type AddState = { status: "idle" } | { status: "busy"; to: "feed" | "follow" } | { status: "error"; message: string };

/** AIが提案した購読フィード。追加するかはユーザーが選ぶ。まだ無いカテゴリは追加したときに一緒に作る */
function SuggestionCard({
  suggestion,
  onAdded,
  onFollowed,
  onCategoryAdded,
}: {
  suggestion: FeedSuggestion;
  /** 追加できた（会話に記録して、画面を移っても追加済みのまま出す） */
  onAdded: (added: NonNullable<FeedSuggestion["added"]>) => void;
  onFollowed?: () => void;
  /** 新しいカテゴリを作った（記事を振り分け直す取得を始める） */
  onCategoryAdded?: () => void;
}) {
  const [state, setState] = useState<AddState>({ status: "idle" });
  let host = suggestion.feed;
  try {
    host = new URL(suggestion.feed).hostname.replace(/^www\./, "");
  } catch {
    /* そのまま表示 */
  }

  async function add(to: "feed" | "follow") {
    setState({ status: "busy", to });
    try {
      const res = await apiFetch(to === "feed" ? "/api/feeds" : "/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: suggestion.feed,
          name: suggestion.name,
          category: suggestion.categoryIsNew ? suggestion.category : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; categoryAdded?: boolean };
      if (!res.ok) throw new Error(json.error ?? `追加できませんでした（HTTP ${res.status}）`);
      const categoryAdded = !!json.categoryAdded;
      setState({ status: "idle" });
      onAdded({ to, categoryAdded });
      if (to === "follow") onFollowed?.();
      if (categoryAdded) onCategoryAdded?.();
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "追加できませんでした" });
    }
  }

  const busy = state.status === "busy";
  const done = suggestion.added;
  return (
    <div className="rounded-3xl border border-sky-300/15 bg-sky-300/[0.06] px-4 py-3">
      <div className="flex items-center gap-2">
        <Rss className="size-3.5 shrink-0 text-sky-300" />
        <span className="truncate text-sm font-semibold text-zinc-100">{suggestion.name}</span>
        <span className="ml-auto shrink-0 text-[11px] text-zinc-500">{host}</span>
      </div>
      {suggestion.reason && <p className="mt-1 text-xs leading-relaxed text-zinc-400">{suggestion.reason}</p>}
      {suggestion.category && <CategoryChip suggestion={suggestion} />}
      {done ? (
        <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-emerald-300">
          <Check className="mt-0.5 size-3.5 shrink-0" />
          {done.categoryAdded
            ? `${done.to === "feed" ? "フィードに追加" : "フォロー"}し、カテゴリ「${suggestion.category?.label}」を作りました。記事を取得し直しています`
            : done.to === "feed"
              ? "フィードに追加しました。次回の取得から候補に入ります"
              : "フォローしました。次回の取得からフォロー画面に出ます"}
        </p>
      ) : (
        <>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void add("feed")}
              className="flex items-center gap-1.5 rounded-full bg-sky-300/90 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
            >
              {busy && state.to === "feed" ? <Loader2 className="size-3.5 animate-spin" /> : <Rss className="size-3.5" />}
              フィードに追加
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void add("follow")}
              className="flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-200 transition-opacity disabled:opacity-40"
            >
              {busy && state.to === "follow" ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />}
              フォロー
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
            {state.status === "error"
              ? `⚠️ ${state.message}`
              : "フィード: AIが関心度で選んでフィード画面に混ぜる／フォロー: 全記事をフォロー画面に出す"}
          </p>
        </>
      )}
    </div>
  );
}

/** 提案フィードの記事が入るカテゴリ。まだ無いものは「追加で新設」と添える */
function CategoryChip({ suggestion }: { suggestion: FeedSuggestion }) {
  const meta = toMeta(suggestion.category!);
  const Icon = meta.icon;
  return (
    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
      <span
        className="flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
        style={{ backgroundColor: rgba(meta.rgb, 0.14), color: rgba(meta.rgb, 1) }}
      >
        <Icon className="size-3" />
        {meta.label}
      </span>
      {suggestion.categoryIsNew ? "カテゴリも新しく作ります" : "のタブに入ります"}
    </p>
  );
}

/** カテゴリを変えたことの知らせ。記事の振り分け直しは取得で行う */
function CategoryChangeNote({ change }: { change: NonNullable<TuneResponse["categoryChange"]> }) {
  const parts = [
    ...change.added.map((l) => `＋${l}`),
    ...change.removed.map((l) => `−${l}`),
    ...change.renamed,
  ];
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-violet-300/15 bg-violet-300/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
      <LayoutGrid className="mt-0.5 size-3.5 shrink-0 text-violet-300" />
      <span>
        カテゴリを変更しました{parts.length ? `（${parts.join("・")}）` : "（振り分けの基準を調整）"}。
        記事を振り分け直しています。
      </span>
    </div>
  );
}

/** AIが挙げたが、カードにできなかった提案。黙って消さずに理由を見せる */
function RejectedNote({
  rejected,
  onManageFeeds,
}: {
  rejected: RejectedSuggestion[];
  /** 一覧シートを開いて、URLを直接入れてもらう */
  onManageFeeds?: () => void;
}) {
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-[11px] leading-relaxed text-zinc-400">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-300/80" />
      <div className="min-w-0">
        <p className="text-zinc-300">カードにできなかった提案</p>
        <ul className="mt-1 space-y-0.5">
          {rejected.map((r, i) => (
            <li key={`${r.url}-${i}`} className="break-words">
              {r.name || hostOf(r.url)}（{hostOf(r.url)}）: {r.reason}
            </li>
          ))}
        </ul>
        {onManageFeeds && (
          <button
            type="button"
            onClick={onManageFeeds}
            className="mt-1.5 flex items-center gap-1 text-sky-200 underline-offset-2 hover:underline"
          >
            <Rss className="size-3" />
            URLを直接入れて追加する
          </button>
        )}
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
