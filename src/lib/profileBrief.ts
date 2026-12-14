import "server-only";
import { categoryLabels } from "./categoryStore";
import { PREFERENCES_LIMIT, readPreferences } from "./data";
import { recentEngagement } from "./userState";

const LABEL: Record<string, string> = { open: "開いた", click: "元記事へ", save: "保存", later: "あとで読む" };

/**
 * 別のAI（Gemini アプリなど）に嗜好プロファイルを書き直してもらうための依頼文。
 * いまのプロファイル・カテゴリ・直近の行動（記事タイトル・配信元だけ）を入れる
 */
export async function buildProfileBrief(): Promise<string> {
  const [prefs, categories, events] = await Promise.all([readPreferences(), categoryLabels(), recentEngagement(14, 60)]);
  const lines = [
    "あなたは個人用ニュースアプリ Ranbiki の「嗜好プロファイル」を改善する手伝いをします。",
    "プロファイルは、別のAIが記事の関心度を採点するときの指示として読まれます。",
    "",
    "## お願い",
    `- 下の「いまのプロファイル」と「最近の行動」を見て、改善したプロファイルの全文を日本語で書いてください（${PREFERENCES_LIMIT}文字以内）。`,
    "- 行動から読み取れる関心の変化・抜けている分野・逆に興味が薄れた分野を反映し、採点に使いやすい具体的な書き方にしてください。",
    "- 出力はプロファイル本文だけにしてください（前置きや説明は不要）。",
    "",
    "## いまのプロファイル",
    prefs.trim() || "（未設定）",
    "",
    "## カテゴリ",
    ...categories.map((c) => `- ${c.label}: ${c.guide}`),
    "",
    "## 最近14日の行動（新しい順）",
    ...(events.length
      ? events.map((e) => `- [${LABEL[e.type] ?? e.type}] ${e.title}（${e.source}）`)
      : ["- （記録なし）"]),
  ];
  return lines.join("\n");
}
