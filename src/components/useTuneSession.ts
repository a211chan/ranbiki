"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage, FeedSuggestion, RejectedSuggestion, TuneResponse } from "@/lib/types";
import { apiFetch } from "./connection";

/** 画面上の発言。AIの返答には購読フィードの提案が付くことがある */
export type TuneMessage = ChatMessage & {
  suggestions?: FeedSuggestion[];
  rejected?: RejectedSuggestion[];
  categoryChange?: TuneResponse["categoryChange"];
};

/** 会話はタブを閉じるまで残す（PWAの再読み込みや画面の切り替えでカードを消さない） */
const STORAGE_KEY = "ranbiki.tune.v1";
const STORED_MESSAGES = 30;
const NO_MESSAGES: TuneMessage[] = [];

function loadStored(): TuneMessage[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as { messages?: unknown } | null;
    return Array.isArray(raw?.messages) ? (raw.messages as TuneMessage[]) : [];
  } catch {
    return [];
  }
}

function store(messages: TuneMessage[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages: messages.slice(-STORED_MESSAGES) }));
  } catch {
    /* 保存できなくても会話は続けられる */
  }
}

/**
 * AIに渡す会話履歴。画面に出したカードと、その後追加したかどうかを書き添える
 * （AIが「さっきの提案」を知らずに同じものを勧めたり、追加したと言ったりしないように）
 */
function toHistory(messages: TuneMessage[]): ChatMessage[] {
  return messages
    .filter((m) => !m.content.startsWith("⚠️"))
    .map(({ role, content, suggestions, rejected }) => {
      const notes: string[] = [];
      for (const s of suggestions ?? []) {
        const state = s.added ? (s.added.to === "feed" ? "フィードに追加済み" : "フォロー済み") : "未追加";
        notes.push(`[提案カード: ${s.name} ${s.feed}（${state}）]`);
      }
      for (const r of rejected ?? []) notes.push(`[カードにできなかった提案: ${r.name} ${r.url}（${r.reason}）]`);
      return { role, content: notes.length ? `${content}\n${notes.join("\n")}` : content };
    });
}

/**
 * チューニングの会話。AppShell で持ち、チューニング画面を離れても会話と返答待ちを続ける。
 * 返答が別の画面にいる間に届いたら unread を立てる（下のメニューに印を出す）
 */
export function useTuneSession({
  active,
  onCategoriesChanged,
}: {
  /** チューニング画面を開いているか */
  active: boolean;
  /** カテゴリが変わった（記事を振り分け直す取得を始める） */
  onCategoriesChanged?: () => void;
}) {
  // null: 保存済みの会話をまだ読んでいない
  const [stored, setMessages] = useState<TuneMessage[] | null>(null);
  const messages = stored ?? NO_MESSAGES;
  const [sending, setSending] = useState(false);
  const [prefs, setPrefs] = useState("");
  const [offline, setOffline] = useState(false);
  const [unread, setUnread] = useState(false);

  // 送信の完了時に「いまどの画面か」「最新のコールバック」を見るため ref に写す
  const activeRef = useRef(active);
  const onCategoriesChangedRef = useRef(onCategoriesChanged);
  useEffect(() => {
    activeRef.current = active;
    onCategoriesChangedRef.current = onCategoriesChanged;
  });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 保存済みの会話を読む（SSR と食い違わないよう描画後に）
    setMessages((m) => [...loadStored(), ...(m ?? [])]);
    apiFetch("/api/preferences")
      .then((r) => r.json())
      .then((j: { preferences: string }) => setPrefs(j.preferences))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (stored) store(stored);
  }, [stored]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- チューニング画面を開いたら既読にする
    if (active) setUnread(false);
  }, [active]);

  const sendingRef = useRef(false);
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const send = useCallback(async (text: string) => {
    const message = text.trim();
    if (!message || sendingRef.current) return;
    sendingRef.current = true;
    const history = toHistory(messagesRef.current);
    setMessages((m) => [...(m ?? []), { role: "user", content: message }]);
    setSending(true);
    let reply: TuneMessage;
    try {
      const res = await apiFetch("/api/tune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      // サーバー再起動中などは JSON 以外（HTML のエラーページ）が返ることがある
      const json = (await res.json().catch(() => ({}))) as Partial<TuneResponse> & { error?: string };
      if (!res.ok || !json.preferences) throw new Error(json.error ?? `サーバーに接続できませんでした（HTTP ${res.status}）`);
      setPrefs(json.preferences);
      setOffline(!!json.offline);
      reply = {
        role: "assistant",
        content: json.reply ?? "",
        suggestions: json.suggestions?.length ? json.suggestions : undefined,
        rejected: json.rejected?.length ? json.rejected : undefined,
        categoryChange: json.categoryChange,
      };
      if (json.categoryChange) onCategoriesChangedRef.current?.();
    } catch (e) {
      reply = { role: "assistant", content: `⚠️ ${e instanceof Error ? e.message : "送信に失敗しました"}` };
    }
    setMessages((m) => [...(m ?? []), reply]);
    if (!activeRef.current) setUnread(true);
    sendingRef.current = false;
    setSending(false);
  }, []);

  /** 提案カードから追加したことを会話に記録する（画面を移っても「追加済み」のまま出す） */
  const markAdded = useCallback(
    (index: number, feed: string, added: NonNullable<FeedSuggestion["added"]>) => {
      setMessages((ms) =>
        (ms ?? []).map((m, i) =>
          i === index && m.suggestions
            ? { ...m, suggestions: m.suggestions.map((s) => (s.feed === feed ? { ...s, added } : s)) }
            : m,
        ),
      );
    },
    [],
  );

  /** プロファイルを読み直す（外部AIの改善案を反映・取り消したとき） */
  const reloadPrefs = useCallback(async () => {
    try {
      const j = (await (await apiFetch("/api/preferences", { cache: "no-store" })).json()) as { preferences: string };
      if (typeof j.preferences === "string") setPrefs(j.preferences);
    } catch {
      /* 次回の読み込みで戻る */
    }
  }, []);

  return { messages, sending, prefs, offline, unread, send, markAdded, reloadPrefs };
}

export type TuneSession = ReturnType<typeof useTuneSession>;
