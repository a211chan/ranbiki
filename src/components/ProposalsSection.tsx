"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Bot, Check, ClipboardPaste, Eye, Loader2, Rss, X } from "lucide-react";
import { useState } from "react";
import type { FeedProposal } from "@/lib/types";
import type { ImportResult, Proposals } from "./useProposals";

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * 外部AIからの提案（保留中）と、別のAIの返答の貼り付け取り込み。
 * 提案はここで承認したものだけが購読フィード／フォローに入る
 */
export function ProposalsSection({
  proposals,
  onAccepted,
}: {
  proposals: Proposals;
  onAccepted: (to: "feed" | "follow") => void;
}) {
  return (
    <section className="mt-6 space-y-5">
      {proposals.pending.length > 0 && (
        <div>
          <h3 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-zinc-300">
            <Bot className="size-3.5 text-amber-200" />
            外部AIからの提案 {proposals.pending.length}件
          </h3>
          <p className="mt-1 px-1 text-[11px] leading-relaxed text-zinc-500">
            承認するまで購読には入りません。ドメインと最新記事を見て、知らないサイトは見送ってください。
          </p>
          <ul className="mt-2 space-y-2">
            <AnimatePresence initial={false}>
              {proposals.pending.map((p) => (
                <ProposalCard key={p.id} proposal={p} proposals={proposals} onAccepted={onAccepted} />
              ))}
            </AnimatePresence>
          </ul>
        </div>
      )}
      <PasteImport proposals={proposals} />
    </section>
  );
}

function PasteImport({ proposals }: { proposals: Proposals }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function run() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setResult(null);
    const r = await proposals.importText(text);
    setBusy(false);
    setResult(r);
    if (r.ok && r.rejected.length === 0) setText("");
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-zinc-200"
      >
        <ClipboardPaste className="size-4 text-amber-200/80" />
        別のAIの返答を貼り付けて取り込む
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 px-4 pb-4">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                maxLength={20_000}
                placeholder="ChatGPT などに「おすすめのRSS」を聞いた返答をそのまま貼り付け。含まれるURLを確かめて、下に提案カードとして並べます（まだ追加はしません）"
                aria-label="別のAIの返答"
                className="w-full resize-y rounded-2xl border border-white/10 bg-black/20 px-3.5 py-3 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-amber-200/40 focus:outline-none"
              />
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => void run()}
                disabled={!text.trim() || busy}
                className="flex items-center gap-1.5 rounded-full bg-amber-200/90 px-4 py-2 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ClipboardPaste className="size-3.5" />}
                {busy ? "フィードを確認中…" : "取り込む"}
              </motion.button>
              {result && <ImportNote result={result} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ImportNote({ result }: { result: ImportResult }) {
  if (!result.ok) {
    return (
      <p className="flex items-start gap-1.5 text-xs leading-relaxed text-amber-200/90">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        {result.error}
      </p>
    );
  }
  return (
    <div className="space-y-1 text-[11px] leading-relaxed">
      {result.added > 0 && (
        <p className="flex items-center gap-1.5 text-emerald-300">
          <Check className="size-3.5" />
          {result.added}件を提案に入れました
        </p>
      )}
      {result.rejected.length > 0 && (
        <ul className="space-y-0.5 text-zinc-400">
          {result.rejected.map((r) => (
            <li key={r.url} className="break-words">
              ⚠️ {r.name || hostname(r.url)}（{hostname(r.url)}）: {r.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type CardState = { status: "idle" } | { status: "busy"; action: "feed" | "follow" | "reject" } | { status: "error"; message: string };

function ProposalCard({
  proposal: p,
  proposals,
  onAccepted,
}: {
  proposal: FeedProposal;
  proposals: Proposals;
  onAccepted: (to: "feed" | "follow") => void;
}) {
  const [state, setState] = useState<CardState>({ status: "idle" });
  // 代わりの提案を「フィードに追加」で承認するとき、きっかけのフィードの購読もやめるか（既定はやめない）
  const [removeRelated, setRemoveRelated] = useState(false);
  const busy = state.status === "busy";
  const alternative = p.related?.kind === "alternative";

  async function decide(action: "feed" | "follow" | "reject") {
    setState({ status: "busy", action });
    const r = await proposals.decide(p.id, action, undefined, {
      removeRelated: action === "feed" && alternative && removeRelated,
    });
    if (!r.ok) {
      setState({ status: "error", message: r.error });
      return;
    }
    if (action !== "reject") onAccepted(action);
  }

  const spin = (a: "feed" | "follow" | "reject") => busy && state.action === a;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 40 }}
      className="rounded-3xl border border-amber-200/15 bg-amber-200/[0.05] px-4 py-3"
    >
      <p className="text-[15px] font-semibold break-all text-amber-100">{hostname(p.feed)}</p>
      <p className="truncate text-[10px] text-zinc-500" title={p.feed}>
        {p.feed}
      </p>
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-300">
        <span className="truncate">{p.name}</span>
        <span className="ml-auto shrink-0 rounded-full bg-amber-300/15 px-1.5 py-px text-[10px] font-medium text-amber-200">
          {p.origin.kind === "agent" ? `外部AI: ${p.origin.agent}` : "貼り付け"}
        </span>
      </div>
      {p.related && (
        <p className="mt-1.5 rounded-2xl bg-amber-200/[0.06] px-3 py-1.5 text-[11px] leading-relaxed text-amber-100/80">
          関心が高いのに投稿が少ない「{p.related.name}」の
          {p.related.kind === "alternative" ? "代わり" : "補い（追加）"}として
        </p>
      )}
      {p.reason && <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{p.reason}</p>}
      {p.latest.length > 0 && (
        <div className="mt-2 rounded-2xl bg-black/20 px-3 py-2">
          <p className="text-[10px] text-zinc-500">最新の記事</p>
          <ul className="mt-0.5 space-y-0.5 text-[12px] leading-snug text-zinc-300">
            {p.latest.map((t, i) => (
              <li key={i} className="line-clamp-2">
                {t}
              </li>
            ))}
          </ul>
        </div>
      )}
      {alternative && p.related && (
        <label className="mt-2 flex items-center gap-2 text-[11px] text-zinc-400">
          <input
            type="checkbox"
            checked={removeRelated}
            disabled={busy}
            onChange={(e) => setRemoveRelated(e.target.checked)}
            className="size-3.5 accent-sky-300"
          />
          フィードに追加したら「{p.related.name}」の購読をやめる
        </label>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("feed")}
          className="flex items-center gap-1.5 rounded-full bg-sky-300/90 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
        >
          {spin("feed") ? <Loader2 className="size-3.5 animate-spin" /> : <Rss className="size-3.5" />}
          フィードに追加
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("follow")}
          className="flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-200 transition-opacity disabled:opacity-40"
        >
          {spin("follow") ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />}
          フォロー
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("reject")}
          className="ml-auto flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-zinc-400 transition-opacity hover:text-zinc-200 disabled:opacity-40"
        >
          {spin("reject") ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
          見送る
        </button>
      </div>
      {state.status === "error" && (
        <p className="mt-2 text-[11px] leading-relaxed text-amber-200/90">⚠️ {state.message}</p>
      )}
    </motion.li>
  );
}
