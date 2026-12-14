import { sanitizeCategories } from "@/lib/categories";
import { readCategories, writeCategories } from "@/lib/categoryStore";
import { PREFERENCES_LIMIT, readArticles, readPreferences, writePreferences } from "@/lib/data";
import { DiscoveryError, discoverFeed } from "@/lib/feedDiscovery";
import { listFeeds } from "@/lib/feeds";
import { hasGeminiKey, type RawFeedSuggestion, type TuneContext, TuneError, tunePreferences } from "@/lib/gemini";
import type { CategoryDef, ChatMessage, FeedSuggestion, RejectedSuggestion, TuneResponse } from "@/lib/types";
import { listWatchSites } from "@/lib/watchlist";

async function buildContext(): Promise<TuneContext> {
  const [feeds, follows, articles, categories] = await Promise.all([
    listFeeds(),
    listWatchSites(),
    readArticles(),
    readCategories(),
  ]);
  const categoryCounts: Record<string, number> = {};
  const sourceCounts: Record<string, number> = {};
  if (!articles.is_dummy) {
    for (const a of articles.articles) {
      categoryCounts[a.category] = (categoryCounts[a.category] ?? 0) + 1;
      sourceCounts[a.source] = (sourceCounts[a.source] ?? 0) + 1;
    }
  }
  return {
    feeds,
    follows: follows.map((s) => ({ name: s.name, feed: s.feed })),
    categoryCounts,
    sourceCounts,
    categories,
  };
}

/** カテゴリ定義の変更点（表示名）。変わらないときは undefined */
function diffCategories(current: CategoryDef[], next: CategoryDef[]): TuneResponse["categoryChange"] {
  if (JSON.stringify(next) === JSON.stringify(current)) return undefined;
  const before = new Map(current.map((c) => [c.id, c]));
  const after = new Set(next.map((c) => c.id));
  return {
    added: next.filter((c) => !before.has(c.id)).map((c) => c.label),
    removed: current.filter((c) => !after.has(c.id)).map((c) => c.label),
    renamed: next
      .filter((c) => before.has(c.id) && before.get(c.id)!.label !== c.label)
      .map((c) => `${before.get(c.id)!.label}→${c.label}`),
  };
}

/**
 * AIの出したカテゴリ定義を検査して保存し、提案フィードにカテゴリを結びつける。
 * 提案フィードのためだけに新しく作るカテゴリは、そのフィードを追加したときまで作らない
 * （フィードの提案は候補が少ない分野に限るので、追加しないと空のタブになる）。
 */
async function applyCategories(
  raw: unknown[] | null,
  current: CategoryDef[],
  suggestions: (FeedSuggestion & { rawCategory: string })[],
): Promise<{ change: TuneResponse["categoryChange"]; suggestions: FeedSuggestion[] }> {
  let next = raw ? sanitizeCategories(raw) : null;
  if (raw && !next) {
    console.warn("[tune] AIのカテゴリ定義が条件を満たさないため見送り", JSON.stringify(raw).slice(0, 300));
  }
  const proposed = next ?? current;
  const existing = new Set(current.map((c) => c.id));
  const deferred = new Set(
    suggestions.map((s) => s.rawCategory).filter((id) => !existing.has(id) && proposed.some((c) => c.id === id)),
  );
  if (next && deferred.size) {
    const rest = sanitizeCategories(next.filter((c) => !deferred.has(c.id)));
    if (rest) next = rest;
    else deferred.clear(); // 外すと条件（個数）を満たさないときは、そのまま作る
  }
  const change = next ? diffCategories(current, next) : undefined;
  if (next && change) await writeCategories(next);

  const out = suggestions.map(({ rawCategory, ...s }) => {
    const category = proposed.find((c) => c.id === rawCategory);
    return category ? { ...s, category, categoryIsNew: deferred.has(rawCategory) } : s;
  });
  return { change, suggestions: out };
}

/** 提案1件の確認にかける時間の上限。返答を待たせすぎない（待つ間に画面を離れられやすい）ため */
const VERIFY_BUDGET_MS = 15_000;

/** フィードを確認できなかった理由を、画面に出す短い言葉にする */
function rejectReason(e: unknown): string {
  if (!(e instanceof DiscoveryError)) return "確認中にエラーが起きました";
  switch (e.kind) {
    case "dns":
      return "サイトが見つかりません";
    case "refused":
      return "サイトが取得を断りました";
    case "http":
      return "サイトがエラーを返しました";
    case "timeout":
      return "サイトが時間内に応答しませんでした";
    case "network":
      return "サイトに接続できませんでした";
    case "private":
    case "invalid":
      return "登録できないURLです";
    default:
      return "RSS/Atomフィードが見つかりません";
  }
}

/**
 * AIの挙げたURLは実在しないこともあるので、実際にフィードが見つかったものだけをカードにする。
 * 取得は内部ネットワーク宛てを拒否する discoverFeed に任せる。
 * カードにしなかったものも理由つきで返し、黙って消えたように見せない。
 */
async function verifySuggestions(
  raw: RawFeedSuggestion[],
  context: TuneContext,
): Promise<{ ok: (FeedSuggestion & { rawCategory: string })[]; rejected: RejectedSuggestion[] }> {
  const subscribed = new Set(context.feeds);
  const followed = new Set(context.follows.map((f) => f.feed));
  const knownReason = (feed: string) =>
    subscribed.has(feed) ? "すでに購読中です" : followed.has(feed) ? "すでにフォロー中です" : null;

  const ok: (FeedSuggestion & { rawCategory: string })[] = [];
  const rejected: RejectedSuggestion[] = [];
  const results = await Promise.allSettled(
    raw.map((s) => (knownReason(s.url) ? Promise.resolve(null) : discoverFeed(s.url, { budgetMs: VERIFY_BUDGET_MS }))),
  );
  const shown = new Set<string>();
  results.forEach((r, i) => {
    const s = raw[i];
    if (r.status !== "fulfilled") {
      console.warn(`[tune] 提案フィードを確認できず: ${s.url} (${r.reason instanceof Error ? r.reason.message : r.reason})`);
      rejected.push({ name: s.name, url: s.url, reason: rejectReason(r.reason) });
      return;
    }
    const found = r.value;
    const known = knownReason(found ? found.feed : s.url);
    if (!found || known) {
      rejected.push({ name: s.name, url: s.url, reason: known ?? "すでに購読中です" });
      return;
    }
    if (shown.has(found.feed)) return; // 同じフィードを2回挙げた
    shown.add(found.feed);
    ok.push({ feed: found.feed, name: s.name || found.title, reason: s.reason, rawCategory: s.category });
  });
  return { ok, rejected };
}

/** 返答の末尾に、カードにできなかった提案のことを添える（返答文と画面のカードの数を食い違わせない） */
function noteRejected(reply: string, shown: number, rejected: RejectedSuggestion[]): string {
  if (!rejected.length) return reply;
  const allKnown = rejected.every((r) => r.reason.startsWith("すでに"));
  if (!shown) {
    return allKnown
      ? `${reply}（おすすめしようとしたサイトは、すでに購読・フォロー中でした）`
      : `${reply}（おすすめしようとしたサイトはフィードを確認できなかったため、カードは出していません。理由は下に出しています）`;
  }
  return `${reply}（ほかに${rejected.length}件はカードにできませんでした。理由は下に出しています）`;
}

/** APIキーが無いときの簡易更新：発言を箇条書きで追記し、上限を超えたら古い項目から削る。 */
function offlineUpdate(current: string, message: string): string {
  const lines = current.trim().split("\n");
  const heading = lines[0]?.startsWith("#") ? lines.shift()! : "# 興味・関心プロファイル";
  const bullets = lines.filter((l) => l.trim());
  bullets.push(`- ${message.replace(/\s+/g, " ").trim()}`);
  while (bullets.length > 1 && [heading, "", ...bullets].join("\n").length > PREFERENCES_LIMIT) {
    bullets.shift();
  }
  return [heading, "", ...bullets].join("\n");
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as
    | { message?: unknown; history?: unknown }
    | null;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) {
    return Response.json({ error: "message is required" }, { status: 400 });
  }
  if (message.length > 1000) {
    return Response.json({ error: "message is too long" }, { status: 400 });
  }
  const history: ChatMessage[] = Array.isArray(body?.history)
    ? (body.history as ChatMessage[]).filter(
        (m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string",
      )
    : [];

  const current = await readPreferences();

  if (!hasGeminiKey()) {
    const preferences = await writePreferences(offlineUpdate(current, message));
    const res: TuneResponse = {
      reply: "オフラインモード（GEMINI_API_KEY 未設定）のため、発言をそのままプロファイルに追記しました。",
      preferences,
      offline: true,
    };
    return Response.json(res);
  }

  try {
    const context = await buildContext();
    const result = await tunePreferences(current, message, history, context);
    const [preferences, verified] = await Promise.all([
      writePreferences(result.preferences),
      verifySuggestions(result.feeds, context),
    ]);
    const { change: categoryChange, suggestions } = await applyCategories(
      result.categories,
      context.categories,
      verified.ok,
    );
    const reply = noteRejected(result.reply, suggestions.length, verified.rejected);
    const res: TuneResponse = {
      reply,
      preferences,
      offline: false,
      suggestions,
      rejected: verified.rejected.length ? verified.rejected : undefined,
      categoryChange,
    };
    return Response.json(res);
  } catch (e) {
    console.error(`[tune] ${new Date().toISOString()}`, e);
    const reason = e instanceof TuneError ? e.userMessage : "AIとの通信に失敗しました。";
    return Response.json({ error: `${reason} プロファイルは変更していません。` }, { status: 502 });
  }
}
