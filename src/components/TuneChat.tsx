"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  Eye,
  LayoutGrid,
  Loader2,
  MessageCircleMore,
  Pencil,
  Plus,
  Rss,
  ScrollText,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { toMeta } from "@/lib/categories";
import { PREFERENCES_LIMIT } from "@/lib/limits";
import type { FeedSuggestion, RejectedSuggestion, TuneResponse } from "@/lib/types";
import { CategoryPill } from "./CategoryPill";
import { apiFetch } from "./connection";
import type { TuneSession } from "./useTuneSession";
import { PreferencesProposals } from "./PreferencesProposals";
import type { Proposals } from "./useProposals";

/** 入力のひな形。押すと入力欄に入り、「」の中を書けばそのまま送れる */
const TEMPLATES = [
  { label: "頻度を増やす", text: "「」の記事を増やしてほしい" },
  { label: "分野を除外", text: "「」の記事は出さないでほしい" },
  { label: "購読フィード提案", text: "いまの好みに合う購読フィードを提案して" },
];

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
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // 会話がまだ無いときは、上の嗜好プロファイルから見せる
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  function send(text: string) {
    if (!text.trim() || sending) return;
    setInput("");
    void session.send(text);
  }

  function fill(text: string) {
    // カーソルを動かす前に、入力欄へ文を反映しておく
    flushSync(() => setInput(text));
    // 「」があればその中に、なければ末尾にカーソルを置く
    const at = text.indexOf("「") + 1 || text.length;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(at, at);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  return (
    <div className="flex min-h-[calc(100dvh-9.5rem)] flex-col">
      <ProfileScroll prefs={prefs} onSaved={() => void session.reloadPrefs()} />
      {proposals && (
        <PreferencesProposals proposals={proposals} current={prefs} onChanged={() => void session.reloadPrefs()} />
      )}

      {/* 会話 */}
      <div className="mt-7 flex items-center gap-2">
        <MessageCircleMore aria-hidden className="size-5 text-gold-300" />
        <h2 className="font-serif text-base font-semibold text-zinc-50">AIと対話して好みを調整する</h2>
        {onManageFeeds && (
          <button
            type="button"
            onClick={onManageFeeds}
            className="ml-auto flex min-h-10 shrink-0 items-center gap-1.5 text-xs text-gold-200 hover:text-gold-100"
          >
            <Rss aria-hidden className="size-3.5" />
            購読中 {feedCount ?? "…"}件
            {proposalCount > 0 && (
              <span className="rounded-full bg-gold-400 px-1.5 text-[10px] font-semibold text-zinc-950">提案 {proposalCount}</span>
            )}
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 pt-3 pb-5">
        {messages.length === 0 && (
          <p className="py-4 text-center text-sm leading-relaxed text-zinc-400">
            興味の変化を話しかけると、
            <br />
            AIがプロファイルを書き換えます。
          </p>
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
                className={`whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "rounded-br-sm border border-gold-500/50 bg-gold-300/15 text-gold-100"
                    : "rounded-bl-sm border border-line bg-surface text-zinc-200"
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

      {/* 入力欄（下のメニューの上に固定） */}
      <form
        onSubmit={onSubmit}
        className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-auto border-t border-line bg-surface px-4 pt-3 pb-2"
      >
        <div className="flex items-end gap-2 rounded-lg border border-line bg-ink py-1 pr-1 pl-2 focus-within:border-gold-500">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={2}
            maxLength={1000}
            placeholder="例：最近はAIエージェントの記事を多めに"
            aria-label="嗜好チューニングのメッセージ"
            className="max-h-32 min-h-12 flex-1 resize-none self-center bg-transparent px-1 py-1.5 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.94 }}
            disabled={!input.trim() || sending}
            aria-label="送信"
            className="shrink-0 text-gold-300 transition-opacity disabled:opacity-45"
          >
            <SendJar />
          </motion.button>
        </div>
        <div className="no-scrollbar -mx-4 mt-1 flex gap-2 overflow-x-auto px-4 py-1">
          {TEMPLATES.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => fill(t.text)}
              className="flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-line px-3 text-xs text-zinc-200 transition-colors hover:border-gold-500"
            >
              <Plus aria-hidden className="size-3.5 text-gold-300" />
              {t.label}
            </button>
          ))}
        </div>
      </form>
    </div>
  );
}

/** 送信ボタン。蒸留したものを受ける小さな壺 */
function SendJar() {
  return (
    <svg aria-hidden viewBox="0 0 56 56" className="size-14">
      <path
        d="M20 5h16M21.5 5c0 5-1.5 8-5.5 12C10 22.5 6 28 6 35c0 10 8 16 14 16h16c6 0 14-6 14-16 0-7-4-12.5-10-18-4-4-5.5-7-5.5-12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="28" y="39" textAnchor="middle" fontSize="13" fontWeight="600" fill="currentColor">
        送信
      </text>
    </svg>
  );
}

/** 現在の嗜好プロファイル。左に軸のある巻物に見立て、長いときは途中まで見せる */
function ProfileScroll({ prefs, onSaved }: { prefs: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  /** 編集中の文。null は編集していない */
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = prefs.trim();
  const length = (draft ?? text).trim().length;
  const long = text.length > 160 || text.split("\n").length > 7;

  async function save() {
    if (draft === null || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: draft }),
      });
      if (!res.ok) throw new Error();
      setDraft(null);
      onSaved();
    } catch {
      setError("保存できませんでした。Mac mini に接続できているか確認してください");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="profile-title">
      <div className="mb-2 flex items-center gap-2">
        <ScrollText aria-hidden className="size-5 text-gold-300" />
        <h2 id="profile-title" className="font-serif text-base font-semibold text-zinc-50">
          現在の嗜好プロファイル
        </h2>
        {draft === null && (
          <button
            type="button"
            onClick={() => setDraft(text)}
            className="ml-auto flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 text-xs text-zinc-300 hover:text-zinc-50"
          >
            <Pencil aria-hidden className="size-3.5" />
            手動で編集
          </button>
        )}
      </div>
      <div className="relative ml-1.5 border border-gold-500 bg-surface py-3.5 pr-4 pl-6">
        <span
          aria-hidden
          className="absolute -inset-y-1.5 -left-1.5 w-3 rounded-[3px] border border-gold-500 bg-raised before:absolute before:-top-1.5 before:left-0.5 before:h-1.5 before:w-1.5 before:bg-gold-500 after:absolute after:-bottom-1.5 after:left-0.5 after:h-1.5 after:w-1.5 after:bg-gold-500"
        />
        {draft === null ? (
          <pre
            className={`font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-zinc-200 ${open || !long ? "" : "line-clamp-7"}`}
          >
            {text || "（未設定）"}
          </pre>
        ) : (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={PREFERENCES_LIMIT}
            rows={10}
            autoFocus
            aria-label="嗜好プロファイル"
            className="w-full resize-y rounded-lg border border-line bg-ink p-3 text-[15px] leading-relaxed text-zinc-100 focus:border-gold-500 focus:outline-none"
          />
        )}
        <div className="mt-2 flex items-center gap-3 text-xs">
          {draft !== null ? (
            <>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || !draft.trim()}
                className="flex min-h-10 items-center gap-1.5 rounded-lg bg-gold-400 px-4 font-semibold text-zinc-950 disabled:opacity-40"
              >
                {saving && <Loader2 className="size-3.5 animate-spin" />}
                保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setError(null);
                }}
                className="min-h-10 px-2 text-zinc-400 hover:text-zinc-200"
              >
                やめる
              </button>
            </>
          ) : (
            long && (
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="min-h-8 text-gold-200 hover:text-gold-100"
              >
                {open ? "たたむ" : "全文を見る"}
              </button>
            )
          )}
          <span className={`ml-auto tabular-nums ${length > PREFERENCES_LIMIT ? "text-shu-300" : "text-zinc-500"}`}>
            {length}/{PREFERENCES_LIMIT}
          </span>
        </div>
        {error && <p className="mt-1 text-xs text-shu-200">{error}</p>}
      </div>
    </section>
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
    <div className="rounded-xl border border-gold-300/15 bg-gold-300/[0.06] px-4 py-3">
      <div className="flex items-center gap-2">
        <Rss className="size-3.5 shrink-0 text-gold-300" />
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
              className="flex items-center gap-1.5 rounded-lg bg-gold-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
            >
              {busy && state.to === "feed" ? <Loader2 className="size-3.5 animate-spin" /> : <Rss className="size-3.5" />}
              フィードに追加
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void add("follow")}
              className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-zinc-200 transition-opacity disabled:opacity-40"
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
  return (
    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
      <CategoryPill meta={toMeta(suggestion.category!)} />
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
    <div className="flex items-start gap-2 rounded-lg border border-gold-300/15 bg-gold-300/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
      <LayoutGrid className="mt-0.5 size-3.5 shrink-0 text-gold-300" />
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
    <div className="flex items-start gap-2 rounded-lg border border-line bg-white/[0.03] px-3.5 py-2.5 text-[11px] leading-relaxed text-zinc-400">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-shu-300/80" />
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
            className="mt-1.5 flex items-center gap-1 text-gold-200 underline-offset-2 hover:underline"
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
