import { sanitizeCategories } from "@/lib/categories";
import { readCategories, writeCategories } from "@/lib/categoryStore";
import { PREFERENCES_SOFT_LIMIT, readArticles, readPreferences, writePreferences } from "@/lib/data";
import { discoverFeed } from "@/lib/feedDiscovery";
import { listFeeds } from "@/lib/feeds";
import { hasGeminiKey, type RawFeedSuggestion, type TuneContext, TuneError, tunePreferences } from "@/lib/gemini";
import type { CategoryDef, ChatMessage, FeedSuggestion, TuneResponse } from "@/lib/types";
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

/**
 * AIの挙げたURLは実在しないこともあるので、実際にフィードが見つかったものだけを返す。
 * 取得は内部ネットワーク宛てを拒否する discoverFeed に任せる。
 */
async function verifySuggestions(
  raw: RawFeedSuggestion[],
  context: TuneContext,
): Promise<(FeedSuggestion & { rawCategory: string })[]> {
  const known = new Set([...context.feeds, ...context.follows.map((f) => f.feed)]);
  const results = await Promise.allSettled(raw.map((s) => discoverFeed(s.url)));
  const out: (FeedSuggestion & { rawCategory: string })[] = [];
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") {
      console.warn(`[tune] 提案フィードを確認できず: ${raw[i].url} (${r.reason instanceof Error ? r.reason.message : r.reason})`);
      return;
    }
    if (known.has(r.value.feed)) return;
    known.add(r.value.feed);
    out.push({ feed: r.value.feed, name: raw[i].name || r.value.title, reason: raw[i].reason, rawCategory: raw[i].category });
  });
  return out;
}

/** APIキーが無いときの簡易更新：発言を箇条書きで追記し、上限を超えたら古い項目から削る。 */
function offlineUpdate(current: string, message: string): string {
  const lines = current.trim().split("\n");
  const heading = lines[0]?.startsWith("#") ? lines.shift()! : "# 興味・関心プロファイル";
  const bullets = lines.filter((l) => l.trim());
  bullets.push(`- ${message.replace(/\s+/g, " ").trim()}`);
  while (bullets.length > 1 && [heading, "", ...bullets].join("\n").length > PREFERENCES_SOFT_LIMIT) {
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
      verified,
    );
    const reply =
      result.feeds.length && !suggestions.length
        ? `${result.reply}（おすすめしようとしたサイトはフィードを確認できなかったため、提案を見送りました）`
        : result.reply;
    const res: TuneResponse = { reply, preferences, offline: false, suggestions, categoryChange };
    return Response.json(res);
  } catch (e) {
    console.error(`[tune] ${new Date().toISOString()}`, e);
    const reason = e instanceof TuneError ? e.userMessage : "AIとの通信に失敗しました。";
    return Response.json({ error: `${reason} プロファイルは変更していません。` }, { status: 502 });
  }
}
