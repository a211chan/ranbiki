"use client";

import { useCallback, useEffect, useState } from "react";
import type { FeedProposal, PreferencesProposal, Proposal } from "@/lib/types";
import { isFeedProposal } from "@/lib/types";
import { apiFetch, onReconnect } from "./connection";

export type ImportResult =
  | { ok: true; added: number; rejected: { url: string; name: string; reason: string }[] }
  | { ok: false; error: string };

type DecideResult = { ok: true } | { ok: false; error: string };

/** 外部AIからの購読フィードの提案（保留キュー）。承認・見送りはここから */
export function useProposals() {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  /** いまのプロファイル（改善案の差分を出すのに使う） */
  const [preferences, setPreferences] = useState<string | null>(null);
  const apply = useCallback((j: { proposals?: Proposal[]; preferences?: string }) => {
    if (Array.isArray(j.proposals)) setProposals(j.proposals);
    if (typeof j.preferences === "string") setPreferences(j.preferences);
  }, []);

  const reload = useCallback(async () => {
    try {
      const res = await apiFetch("/api/proposals", { cache: "no-store" });
      if (!res.ok) return;
      apply((await res.json()) as { proposals?: Proposal[]; preferences?: string });
    } catch {
      /* 接続が戻ったら読み直す */
    }
  }, [apply]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回読み込み
    void reload();
    // エージェントからの提案は裏で届くので、アプリに戻ったときにも読み直す
    const onVisible = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", onVisible);
    const off = onReconnect(() => void reload());
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      off();
    };
  }, [reload]);

  const importText = useCallback(async (text: string, type: "feed" | "preferences" = "feed"): Promise<ImportResult> => {
    try {
      const res = await apiFetch("/api/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(type === "preferences" ? { type, text } : { text }),
      });
      const j = (await res.json()) as {
        proposals?: Proposal[];
        preferences?: string;
        added?: number;
        rejected?: { url: string; name: string; reason: string }[];
        error?: string;
      };
      if (!res.ok || !j.proposals) return { ok: false, error: j.error ?? `HTTP ${res.status}` };
      apply(j);
      return { ok: true, added: j.added ?? 0, rejected: j.rejected ?? [] };
    } catch {
      return { ok: false, error: "サーバーに接続できませんでした" };
    }
  }, [apply]);

  const decide = useCallback(async (
    id: string,
    action: "feed" | "follow" | "reject" | "apply" | "revert",
    text?: string,
    opts: { removeRelated?: boolean } = {},
  ): Promise<DecideResult> => {
    try {
      const res = await apiFetch("/api/proposals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, text, ...(opts.removeRelated && { removeRelated: true }) }),
      });
      const j = (await res.json()) as { proposals?: Proposal[]; preferences?: string; error?: string };
      apply(j);
      if (!res.ok) {
        if (res.status === 404 || res.status === 409) void reload();
        return { ok: false, error: j.error ?? `HTTP ${res.status}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "サーバーに接続できませんでした" };
    }
  }, [reload, apply]);

  const pending = proposals.filter((p): p is FeedProposal => isFeedProposal(p) && p.status === "pending");
  const prefsPending = proposals.filter(
    (p): p is PreferencesProposal => p.type === "preferences" && p.status === "pending",
  );
  /** 反映済みで、まだ取り消していない最新の改善案（「元に戻す」を出す） */
  const prefsApplied = proposals.find(
    (p): p is PreferencesProposal => p.type === "preferences" && p.status === "accepted" && !p.reverted,
  );
  return { proposals, pending, prefsPending, prefsApplied, preferences, importText, decide, reload };
}

export type Proposals = ReturnType<typeof useProposals>;
