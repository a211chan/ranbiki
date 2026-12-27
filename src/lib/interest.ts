/** 関心度の段階。一覧のカードの大きさと、載せる情報の量を決める */
export type InterestTier = "feature" | "standard" | "compact" | "line";

/** 85以上=大（2列・注目ポイントと要約）/ 65〜84=標準（注目ポイント）/ 40〜64=小（タイトル中心）/ 39以下=1行 */
export function interestTier(score: number): InterestTier {
  if (score >= 85) return "feature";
  if (score >= 65) return "standard";
  if (score >= 40) return "compact";
  return "line";
}

const HOOK_LENGTH = 40;

/**
 * カードに出す注目ポイント。hook の無い記事（追加前に要約したもの・AIなしの取得）は、
 * 要約の最初の1文を40字までに詰めて代わりにする。どちらも無ければ空
 */
export function articleHook(a: { hook?: string; summary: string }): string {
  if (a.hook) return a.hook;
  const text = a.summary.replace(/\s+/g, " ").trim();
  const end = text.indexOf("。");
  const first = end > 0 ? text.slice(0, end) : text;
  const chars = [...first];
  return chars.length <= HOOK_LENGTH ? first : chars.slice(0, HOOK_LENGTH - 1).join("") + "…";
}

const KANJI_DIGITS = "〇一二三四五六七八九";

/** 関心度（0〜100）を漢数字にする。大きいカードの印に使う（94 → 九十四） */
export function kanjiScore(score: number): string {
  const n = Math.min(100, Math.max(0, Math.round(score)));
  if (n === 100) return "百";
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (!tens) return KANJI_DIGITS[ones];
  return `${tens > 1 ? KANJI_DIGITS[tens] : ""}十${ones ? KANJI_DIGITS[ones] : ""}`;
}
