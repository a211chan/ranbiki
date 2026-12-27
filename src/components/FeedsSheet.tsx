"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, Loader2, Plus, Rss, Trash2, Undo2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { FeedOrigin } from "@/lib/types";
import { BottomSheet } from "./BottomSheet";
import { MoveButton, MoveNotice } from "./MoveSource";
import { ProposalsSection } from "./ProposalsSection";
import type { Proposals } from "./useProposals";
import { UNDO_MS, type Feeds } from "./useFeeds";
import type { SourceMove } from "./useSourceMove";

interface Props {
  open: boolean;
  onClose: () => void;
  feeds: Feeds;
  proposals: Proposals;
  /** フォローへ移す */
  mover: SourceMove;
  /** 提案をフォローで承認した（フォロー中のサイトを読み直す） */
  onFollowed: () => void;
}

const ORIGIN_BADGE: Record<FeedOrigin, { label: string; className: string } | null> = {
  tune: { label: "チューニング", className: "bg-gold-300/15 text-gold-200" },
  manual: { label: "手動", className: "bg-gold-300/15 text-gold-200" },
  agent: { label: "外部AI", className: "bg-gold-300/15 text-gold-200" },
  // feeds.txt に直接書いた行（ひな形を含む）は印を付けない
  file: null,
};

/** 残り件数を出し始める目安 */
const NEAR_LIMIT = 5;

export function FeedsSheet({ open, onClose, feeds, proposals, mover, onFollowed }: Props) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const remaining = feeds.max - feeds.count;
  const full = remaining <= 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy || full) return;
    setBusy(true);
    setError(null);
    setAdded(null);
    const res = await feeds.add(url, name);
    setBusy(false);
    if (res.ok) {
      setUrl("");
      setName("");
      setAdded(res.title || "フィード");
    } else {
      setError(res.error);
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="購読フィード" icon={<Rss className="size-5 text-gold-300" />}>
      <p className="text-sm leading-relaxed text-zinc-400">
        購読フィードの記事は、AIが関心度で選んでフィード画面に混ぜます。全件読みたいサイトは「フォローへ」で移せます。
      </p>

      <form onSubmit={onSubmit} className="mt-5 space-y-2">
        <input
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com（サイトかRSSのURL）"
          aria-label="サイトのURL"
          disabled={full}
          className="w-full rounded-lg border border-line bg-white/[0.04] px-4 py-3 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:border-gold-300/40 focus:outline-none disabled:opacity-50"
        />
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="表示名（省略可）"
            aria-label="表示名"
            maxLength={60}
            disabled={full}
            className="min-w-0 flex-1 rounded-lg border border-line bg-white/[0.04] px-4 py-3 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:border-gold-300/40 focus:outline-none disabled:opacity-50"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.95 }}
            disabled={!url.trim() || busy || full}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-gold-400 px-5 text-sm font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {busy ? "確認中" : "追加"}
          </motion.button>
        </div>
        {busy && <p className="text-xs text-zinc-500">サイトのRSSフィードを探しています…</p>}
        <AnimatePresence>
          {error && (
            <motion.p
              key="error"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 overflow-hidden text-xs leading-relaxed text-shu-200/90"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {error}
            </motion.p>
          )}
          {added && !error && (
            <motion.p
              key="added"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 overflow-hidden text-xs leading-relaxed text-emerald-300"
            >
              <Check className="mt-0.5 size-3.5 shrink-0" />
              「{added}」を追加しました。次回の取得から候補に入ります
            </motion.p>
          )}
        </AnimatePresence>
      </form>

      <ProposalsSection
        proposals={proposals}
        onAccepted={(to) => (to === "feed" ? void feeds.reload() : onFollowed())}
      />

      <div className="mt-6 flex items-baseline justify-between px-1 text-xs text-zinc-500">
        <span>
          {feeds.count}件{feeds.usingSample && "（ひな形）"}
        </span>
        {remaining <= NEAR_LIMIT && (
          <span className={full ? "text-shu-300" : "text-zinc-400"}>
            {full ? `上限の${feeds.max}件に達しています` : `あと${remaining}件まで追加できます`}
          </span>
        )}
      </div>
      {feeds.usingSample && (
        <p className="mt-1 px-1 text-[11px] leading-relaxed text-zinc-500">
          まだ feeds.txt が無いため、ひな形を表示しています。追加・削除すると feeds.txt が作られます。
        </p>
      )}

      <ul className="mt-2 space-y-2">
        <AnimatePresence initial={false}>
          {feeds.entries.map((f) => {
            const removing = feeds.pending.includes(f.url);
            const badge = ORIGIN_BADGE[f.origin];
            return (
              <motion.li
                key={f.url}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 40 }}
                className="relative overflow-hidden rounded-lg border border-gold-300/10 bg-gold-300/[0.04] px-4 py-3"
              >
                <div className={`flex items-center gap-3 ${removing ? "opacity-40" : ""}`}>
                  <Rss className="size-4 shrink-0 text-gold-300/70" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-100">{f.name}</p>
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500">
                      {/* 表示名がドメインのままなら2回は出さない */}
                      {f.name !== f.host && <span className="max-w-full truncate">{f.host}</span>}
                      {badge && (
                        <span className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium ${badge.className}`}>
                          {badge.label}
                        </span>
                      )}
                      <span className="shrink-0 tabular-nums">{f.name !== f.host || badge ? "· " : ""}表示中 {f.candidates}件</span>
                      {f.stats && (
                        <span
                          className={`shrink-0 tabular-nums ${f.stats.lowPostsHighInterest ? "text-shu-200/80" : ""}`}
                          title="直近30日の投稿数と関心度"
                        >
                          · 30日 {f.stats.posts}件{f.stats.interest !== null && ` · 関心 ${f.stats.interest}`}
                        </span>
                      )}
                    </p>
                  </div>
                  {!removing && <MoveButton feed={f.url} name={f.name} to="follow" mover={mover} />}
                  {!removing && (
                    <button
                      type="button"
                      onClick={() => feeds.remove(f.url)}
                      aria-label={`${f.name} の購読をやめる`}
                      className="rounded-full p-2 text-zinc-500 transition-colors hover:bg-white/5 hover:text-shu-300"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
                {removing && (
                  <>
                    <button
                      type="button"
                      onClick={() => feeds.undo(f.url)}
                      className="absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-white/15"
                    >
                      <Undo2 className="size-3.5" />
                      元に戻す
                    </button>
                    {/* 確定までの残り時間 */}
                    <motion.span
                      aria-hidden
                      initial={{ scaleX: 1 }}
                      animate={{ scaleX: 0 }}
                      transition={{ duration: UNDO_MS / 1000, ease: "linear" }}
                      className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-shu-300/60"
                    />
                  </>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
        {feeds.loaded && feeds.entries.length === 0 && (
          <li className="py-6 text-center text-sm text-zinc-500">購読しているフィードはありません</li>
        )}
      </ul>
      <MoveNotice mover={mover} />
    </BottomSheet>
  );
}
