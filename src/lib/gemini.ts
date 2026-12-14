import "server-only";
import { CATEGORY_COLORS, CATEGORY_ICONS, MAX_CATEGORIES, MIN_CATEGORIES } from "./categories";
import type { CategoryDef, ChatMessage } from "./types";
import { PREFERENCES_LIMIT } from "./data";

export const DEFAULT_MODEL = "gemini-3.8-flash";

export function hasGeminiKey(): boolean {
  return !!process.env.GEMINI_API_KEY?.trim();
}

/** AIが挙げた購読候補（URLはまだ確かめていない） */
export interface RawFeedSuggestion {
  name: string;
  url: string;
  reason: string;
  /** 記事が入るカテゴリの id（いまのカテゴリか、categories で新しく作るもの） */
  category: string;
}

interface TuneResult {
  reply: string;
  preferences: string;
  feeds: RawFeedSuggestion[];
  /** カテゴリを変えるときだけ、新しい定義の全体（変えないときは null） */
  categories: unknown[] | null;
}

/** フィードの提案に使う、いまの記事の集まり方 */
export interface TuneContext {
  /** 購読フィード（AIが選別してフィード画面に出す） */
  feeds: string[];
  /** フォロー中のサイト（全件をフォロー画面に出す） */
  follows: { name: string; feed: string }[];
  /** 直近の取得で候補になった記事のカテゴリ別件数 */
  categoryCounts: Record<string, number>;
  /** 直近の取得で候補になった記事の配信元別件数 */
  sourceCounts: Record<string, number>;
  /** いまのカテゴリ定義（並び順が優先順位、最後が受け皿） */
  categories: CategoryDef[];
}

/**
 * ユーザーの発言を受けて嗜好プロファイルを書き換える。
 * 依存を増やさないため REST API を直接呼ぶ。
 */
export async function tunePreferences(
  current: string,
  message: string,
  history: ChatMessage[],
  context: TuneContext,
): Promise<TuneResult> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;

  const system = [
    "あなたはパーソナルニュースアプリ「Ranbiki」の嗜好チューニング担当です。",
    "ユーザーとの会話から興味・関心の変化を読み取り、嗜好プロファイル(Markdown)を更新してください。",
    `- プロファイルは${PREFERENCES_LIMIT}文字以内。古い・矛盾する項目は統合または削除する。`,
    "- 見出し1行＋箇条書きの形式を保つ。「強い関心」「要点のみ」「不要」など温度感を書き分ける。",
    "- reply は変更点を短く伝える日本語（2文以内）。嗜好に関係ない発言なら preferences は現状のまま返す。",
    "",
    "記事は購読フィードから集めた候補をAIが関心度で選んで並べる。プロファイルを変えても、候補に無い分野の記事は増えない。",
    "- ユーザーが増やしたい分野の記事が「いまの候補」にほとんど無いとき（目安: その分野が数件以下）だけ、feeds に購読フィードを最大3件提案する。",
    "- ただし、ユーザーが購読先・サイト・メディアのおすすめをはっきり求めたときは、件数の目安に関係なく feeds に提案してよい。",
    "- 提案するのは、RSS/Atom を公開していると確信できる実在の専門メディア・公式ブログだけ。url はフィードURLかサイトのトップページ。確信が無ければ提案しない。",
    "- すでに購読中・フォロー中のサイトは提案しない。提案しないときは feeds を空配列にする。",
    "- reason はそのサイトを勧める理由（日本語30字以内）。提案したときは reply でも一言触れる（追加するかはユーザーが画面で選ぶ）。",
    "- 画面のカードは feeds に入れたものからしか作られない。サイトやメディアの名前を勧める形で reply に書くのは、feeds に入れたときだけにする。",
    "- 購読・フォローの追加は、ユーザーが画面のカードを押して行う。あなたは追加できないので、「追加しました」とは言わない。",
    "- 会話履歴の [提案カード: …] は、そのとき画面に出したカードと、その後ユーザーが追加したかどうか。[カードにできなかった提案: …] はURLを確かめられず出せなかったもの。同じURLを繰り返し提案しない。",
    "- category には、そのサイトの記事が主に入るカテゴリの id を入れる。当てはまるカテゴリが無ければ、その分野のカテゴリを categories に新しく作り、その id を入れる。",
    "",
    "フィードの記事はカテゴリ（タブ）に分けて表示する。カテゴリも嗜好に合わせて見直す。",
    "- プロファイルに継続的な関心（「関心あり」以上）があるのに、どのカテゴリにも当てはまらない分野があれば、カテゴリを追加して categoriesChanged を true にする（例: プロ野球への関心 → スポーツ）。",
    "- 提案したフィードのために作ったカテゴリは、ユーザーがそのフィードを追加したときに作られる（追加しなければ作られない）。",
    "- 「不要」「除外」になった分野だけのカテゴリは削除してよい。似たカテゴリは統合してよい。関心の強い分野は並びの前へ。最後のカテゴリは、どれにも当てはまらない記事の受け皿として残す。",
    `- カテゴリは${MIN_CATEGORIES}〜${MAX_CATEGORIES}個。意味が変わらないカテゴリは id をそのまま使う。新しい id は英小文字の短い単語（例: sports, stocks）。label は日本語6字以内。`,
    `- icon は次から選ぶ: ${Object.keys(CATEGORY_ICONS).join(", ")}`,
    `- color は次から選び、なるべく重ならないようにする: ${Object.keys(CATEGORY_COLORS).join(", ")}`,
    "- guide はAIが記事を振り分けるための範囲の説明（80字以内。ほかのカテゴリとの境目も書く）。",
    "- 変えるときは categories に新しい定義の全体を並び順どおりに入れ、reply で変更点に触れる。変えないときは categoriesChanged を false にし、categories は空配列。",
    "- カテゴリを頻繁に変えない。会話から分野の関心がはっきり読み取れるときだけ変える。",
  ].join("\n");

  const top = (counts: Record<string, number>) =>
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ") || "（なし）";
  const situation = [
    "## いまの候補（直近の取得）",
    `- カテゴリ別: ${top(context.categoryCounts)}`,
    `- 配信元別: ${top(context.sourceCounts)}`,
    "## 購読中のフィード",
    ...(context.feeds.length ? context.feeds.map((f) => `- ${f}`) : ["- （なし）"]),
    "## フォロー中のサイト",
    ...(context.follows.length ? context.follows.map((f) => `- ${f.name} ${f.feed}`) : ["- （なし）"]),
    "## いまのカテゴリ（並び順が優先順位。最後は受け皿）",
    JSON.stringify(context.categories),
  ].join("\n");

  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    {
      role: "user",
      parts: [{ text: `${situation}\n\n## 現在のプロファイル\n${current}\n\n## ユーザーの発言\n${message}` }],
    },
  ];

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: {
      temperature: 0.4,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          reply: { type: "STRING" },
          preferences: { type: "STRING" },
          feeds: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING" },
                url: { type: "STRING" },
                reason: { type: "STRING" },
                category: { type: "STRING" },
              },
              required: ["name", "url", "reason", "category"],
            },
          },
          categoriesChanged: { type: "BOOLEAN" },
          categories: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                id: { type: "STRING" },
                label: { type: "STRING" },
                icon: { type: "STRING" },
                color: { type: "STRING" },
                guide: { type: "STRING" },
              },
              required: ["id", "label", "icon", "color", "guide"],
            },
          },
        },
        required: ["reply", "preferences", "feeds", "categoriesChanged", "categories"],
      },
    },
  });

  // 混雑（429/5xx）・タイムアウト・応答の欠けは一時的なことが多いので、1回だけやり直す
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await callOnce(model, key, body, current);
    } catch (e) {
      lastError = e;
      if (!(e instanceof TuneError) || !e.retryable) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastError;
}

export class TuneError extends Error {
  constructor(
    message: string,
    /** 画面に出す短い理由 */
    readonly userMessage: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

async function callOnce(model: string, key: string, body: string, current: string): Promise<TuneResult> {
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body,
        signal: AbortSignal.timeout(60_000),
      },
    );
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new TuneError(
      `Gemini request failed: ${e instanceof Error ? e.message : String(e)}`,
      timeout ? "AIの応答が時間内に返ってきませんでした。" : "AIに接続できませんでした。",
      true,
    );
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    const userMessage =
      res.status === 429
        ? "AIの利用上限に達しています。しばらく待ってから送ってください。"
        : res.status === 401 || res.status === 403
          ? "Gemini APIキーが無効です。"
          : res.status === 404
            ? `モデル「${model}」が使えません（GEMINI_MODEL を確認）。`
            : `AIがエラーを返しました（${res.status}）。`;
    throw new TuneError(`Gemini API error ${res.status}: ${detail}`, userMessage, res.status === 429 || res.status >= 500);
  }

  const json = await res.json();
  const candidate = json?.candidates?.[0];
  // 思考過程（thought）のパートを除き、本文のパートをつなげる
  const text: string = (candidate?.content?.parts ?? [])
    .filter((p: { text?: string; thought?: boolean }) => typeof p.text === "string" && !p.thought)
    .map((p: { text: string }) => p.text)
    .join("");
  let parsed: TuneResult & { categoriesChanged?: boolean };
  try {
    parsed = JSON.parse(text) as TuneResult & { categoriesChanged?: boolean };
  } catch {
    const reason = candidate?.finishReason ?? json?.promptFeedback?.blockReason ?? "empty";
    throw new TuneError(
      `Gemini returned unparsable output (finishReason=${reason}): ${text.slice(0, 200)}`,
      reason === "SAFETY" || reason === "PROHIBITED_CONTENT"
        ? "AIが内容を理由に応答を止めました。言い回しを変えて送ってください。"
        : "AIの応答を読み取れませんでした。",
      reason !== "SAFETY" && reason !== "PROHIBITED_CONTENT",
    );
  }
  if (typeof parsed.reply !== "string" || !parsed.reply.trim()) parsed.reply = "プロファイルを更新しました。";
  if (typeof parsed.preferences !== "string" || !parsed.preferences.trim()) parsed.preferences = current;
  parsed.feeds = (Array.isArray(parsed.feeds) ? parsed.feeds : [])
    .filter((f) => f && typeof f.url === "string" && typeof f.name === "string")
    .slice(0, 3)
    .map((f) => ({
      name: f.name.slice(0, 60),
      url: f.url.trim(),
      reason: String(f.reason ?? "").slice(0, 60),
      category: String(f.category ?? "").trim().toLowerCase(),
    }));
  parsed.categories = parsed.categoriesChanged && Array.isArray(parsed.categories) ? parsed.categories : null;
  return parsed;
}
