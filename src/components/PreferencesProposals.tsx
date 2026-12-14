"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Bot, Check, ClipboardCopy, ClipboardPaste, Loader2, PencilLine, Undo2, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { PreferencesProposal } from "@/lib/types";
import { apiFetch } from "./connection";
import type { Proposals } from "./useProposals";

import { PREFERENCES_LIMIT } from "@/lib/limits";

const SOFT_LIMIT = PREFERENCES_LIMIT;

/**
 * 外部AI（Hermes・貼り付けた Gemini の出力など）からの嗜好プロファイルの改善案。
 * いまのプロファイルとの差分を見せ、反映するかはユーザーが決める
 */
export function PreferencesProposals({
  proposals,
  current,
  onChanged,
}: {
  proposals: Proposals;
  /** いまのプロファイル（チューニングの会話で変わったら、それと比べる） */
  current: string;
  /** プロファイルを書き換えた（反映・取り消し） */
  onChanged: () => void;
}) {
  const applied = proposals.prefsApplied;
  const canUndo = !!applied && (applied.applied ?? applied.text).trim() === current.trim();

  return (
    <div className="mt-3 space-y-3">
      {canUndo && applied && <AppliedNote proposal={applied} proposals={proposals} onChanged={onChanged} />}
      <AnimatePresence initial={false}>
        {proposals.prefsPending.map((p) => (
          <ProposalCard key={p.id} proposal={p} current={current} proposals={proposals} onChanged={onChanged} />
        ))}
      </AnimatePresence>
      <PasteProfile proposals={proposals} />
    </div>
  );
}

// ------------------------------------------------------------------ 差分

type Part = { kind: "same" | "add" | "del"; text: string };

/** 文（。や改行の区切り）単位に分ける。プロファイルは短いので文単位の差分で十分読める */
function sentences(s: string): string[] {
  return s.split(/(?<=[。．！？!?\n])/).filter((x) => x.length > 0);
}

/** 文単位の最長共通部分列で差分を作る */
function diff(a: string, b: string): Part[] {
  const x = sentences(a);
  const y = sentences(b);
  const n = x.length;
  const m = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = x[i].trim() === y[j].trim() ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: Part[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i].trim() === y[j].trim()) {
      out.push({ kind: "same", text: y[j] });
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
      out.push({ kind: "add", text: y[j++] });
    } else {
      out.push({ kind: "del", text: x[i++] });
    }
  }
  return out;
}

function Diff({ from, to }: { from: string; to: string }) {
  const parts = useMemo(() => diff(from, to), [from, to]);
  return (
    <p className="whitespace-pre-wrap rounded-2xl bg-black/25 px-3.5 py-3 text-[13px] leading-relaxed">
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i} className="text-zinc-400">
            {p.text}
          </span>
        ) : p.kind === "add" ? (
          <ins key={i} className="rounded bg-emerald-400/15 text-emerald-200 no-underline">
            {p.text}
          </ins>
        ) : (
          <del key={i} className="rounded bg-rose-400/10 text-rose-300/80 decoration-rose-300/60">
            {p.text}
          </del>
        ),
      )}
    </p>
  );
}

// ------------------------------------------------------------------ カード

type CardState =
  | { status: "idle" }
  | { status: "busy"; action: "apply" | "reject" }
  | { status: "error"; message: string };

function ProposalCard({
  proposal: p,
  current,
  proposals,
  onChanged,
}: {
  proposal: PreferencesProposal;
  current: string;
  proposals: Proposals;
  onChanged: () => void;
}) {
  const [state, setState] = useState<CardState>({ status: "idle" });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.text);
  const busy = state.status === "busy";
  const stale = p.base.trim() !== current.trim();
  const text = editing ? draft : p.text;
  const len = text.trim().length;

  async function decide(action: "apply" | "reject") {
    setState({ status: "busy", action });
    const r = await proposals.decide(p.id, action, action === "apply" && editing ? draft : undefined);
    if (!r.ok) {
      setState({ status: "error", message: r.error });
      return;
    }
    if (action === "apply") onChanged();
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 40 }}
      className="rounded-3xl border border-amber-200/15 bg-amber-200/[0.05] px-4 py-3"
    >
      <div className="flex items-center gap-1.5">
        <Bot className="size-4 text-amber-200" />
        <span className="text-sm font-semibold text-zinc-100">プロファイルの改善案</span>
        <span className="ml-auto shrink-0 rounded-full bg-amber-300/15 px-1.5 py-px text-[10px] font-medium text-amber-200">
          {p.origin.kind === "agent" ? `外部AI: ${p.origin.agent}` : "貼り付け"}
        </span>
      </div>
      {p.reason && <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{p.reason}</p>}
      {stale && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-200/90">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          この案が届いたあとでプロファイルが変わっています。差分は「いま」のプロファイルとの比較です
        </p>
      )}
      <div className="mt-2">
        {editing ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={8}
            maxLength={PREFERENCES_LIMIT}
            aria-label="反映するプロファイル"
            className="w-full resize-y rounded-2xl border border-white/10 bg-black/25 px-3.5 py-3 text-[13px] leading-relaxed text-zinc-100 focus:border-amber-200/40 focus:outline-none"
          />
        ) : (
          <Diff from={current} to={p.text} />
        )}
        <p className={`mt-1 text-right text-[10px] tabular-nums ${len > SOFT_LIMIT ? "text-amber-300" : "text-zinc-500"}`}>
          {len}/{SOFT_LIMIT}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={() => void decide("apply")}
          className="flex items-center gap-1.5 rounded-full bg-violet-300/90 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
        >
          {busy && state.action === "apply" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          {editing ? "手直しして反映" : "反映する"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setEditing((v) => !v)}
          className="flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-200 transition-opacity disabled:opacity-40"
        >
          <PencilLine className="size-3.5" />
          {editing ? "差分を見る" : "手直しする"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("reject")}
          className="ml-auto flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-zinc-400 transition-opacity hover:text-zinc-200 disabled:opacity-40"
        >
          {busy && state.action === "reject" ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
          見送る
        </button>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
        {state.status === "error"
          ? `⚠️ ${state.message}`
          : "反映すると次回の取得で全記事を採り直します（数分・少し費用がかかります）"}
      </p>
    </motion.div>
  );
}

/** 反映した直後の改善案。チューニングで書き換えるまでは元に戻せる */
function AppliedNote({
  proposal,
  proposals,
  onChanged,
}: {
  proposal: PreferencesProposal;
  proposals: Proposals;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function undo() {
    setBusy(true);
    const r = await proposals.decide(proposal.id, "revert");
    setBusy(false);
    if (r.ok) onChanged();
    else setError(r.error);
  }
  return (
    <div className="flex items-center gap-2 rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.05] px-3.5 py-2.5 text-xs text-emerald-200">
      <Check className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {proposal.origin.kind === "agent" ? `${proposal.origin.agent} の改善案` : "貼り付けた改善案"}を反映しました
        {error && <span className="block text-amber-200/90">⚠️ {error}</span>}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void undo()}
        className="flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 font-semibold text-zinc-100 hover:bg-white/15 disabled:opacity-40"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
        元に戻す
      </button>
    </div>
  );
}

function PasteProfile({ proposals }: { proposals: Proposals }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    const r = await proposals.importText(text, "preferences");
    setBusy(false);
    if (r.ok) {
      setText("");
      setOpen(false);
    } else {
      setError(r.error);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs text-zinc-300"
      >
        <ClipboardPaste className="size-3.5 text-amber-200/80" />
        別のAIが書いたプロファイル案を貼り付ける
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
              <CopyBrief />
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                maxLength={PREFERENCES_LIMIT}
                placeholder={`Gemini などに、いまのプロファイルと最近読んだ記事を渡して書き直してもらった全文を貼り付け（${PREFERENCES_LIMIT}文字まで）。差分を確かめてから反映できます`}
                aria-label="プロファイル案"
                className="w-full resize-y rounded-2xl border border-white/10 bg-black/20 px-3.5 py-3 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-amber-200/40 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void run()}
                disabled={!text.trim() || busy}
                className="flex items-center gap-1.5 rounded-full bg-amber-200/90 px-4 py-2 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ClipboardPaste className="size-3.5" />}
                差分を見る
              </button>
              {error && <p className="text-xs text-amber-200/90">⚠️ {error}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** 別のAIに渡す依頼文（いまのプロファイル＋最近読んだ記事）をコピーする */
function CopyBrief() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  async function copy() {
    setState("busy");
    try {
      const j = (await (await apiFetch("/api/preferences/brief", { cache: "no-store" })).json()) as { brief?: string };
      if (!j.brief) throw new Error();
      await navigator.clipboard.writeText(j.brief);
      setState("done");
    } catch {
      setState("error");
    }
  }
  return (
    <div className="flex items-center gap-2 text-[11px] text-zinc-500">
      <button
        type="button"
        onClick={() => void copy()}
        disabled={state === "busy"}
        className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-200 disabled:opacity-40"
      >
        {state === "busy" ? <Loader2 className="size-3.5 animate-spin" /> : <ClipboardCopy className="size-3.5" />}
        依頼文をコピー
      </button>
      {state === "done"
        ? "コピーしました。Gemini などに貼って、返ってきた全文を下に貼ってください"
        : state === "error"
          ? "コピーできませんでした"
          : "いまのプロファイルと最近読んだ記事の一覧が入ります"}
    </div>
  );
}
