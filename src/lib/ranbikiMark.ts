// 三段重ね蘭引マークの形状定義（viewBox 0 0 64 64）。
// ヘッダー用 React コンポーネントと PWA アイコン生成（/icons/[size]）で共有する。
// public/ranbiki.svg も同じ形状なので、変更時は合わせて更新すること。

/**
 * アイコンの版。manifest.json・sw.js の `?v=` と同じ値にする（tests/icons.test.mjs で確かめる）。
 * Chrome は manifest の icons 欄が変わらないとホーム画面のアイコンを更新しないので、色や形を変えたら付け替える
 */
export const ICON_VERSION = "kohaku";

export const MARK_VIEWBOX = "0 0 64 64";
export const MARK_STROKE_WIDTH = 2.6;

/** 淡い琥珀 → 濃い琥珀（左上から右下へ） */
export const MARK_GRADIENT = {
  from: "#F4E2BC",
  via: "#E0B15E",
  to: "#D3973E",
  x1: 8,
  y1: 12,
  x2: 54,
  y2: 52,
} as const;

/** 線で描く部品 */
export const MARK_STROKES = [
  // 上段: ドーム型の蓋
  "M17.5 23.5A12.5 12.5 0 0 1 42.5 23.5Z",
  // 蓋右上の小さな注ぎ口
  "M38.8 14.7l3-3",
  // 中段: 冷却槽
  "M20 27h20a4 4 0 0 1 4 4v3.5a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V31a4 4 0 0 1 4-4Z",
  // 中段右の導管（下へ折れる）
  "M44 30.5h3.5a2.5 2.5 0 0 1 2.5 2.5v6",
  // 下段: 器
  "M15 42h30a1 1 0 0 1 1 1.1C44.8 50.4 38.6 55.5 30 55.5S15.2 50.4 14 43.1A1 1 0 0 1 15 42Z",
  // 器の取っ手
  "M14.6 44.5H11.5a2.5 2.5 0 0 0-2.5 2.5v.3a3 3 0 0 0 2.2 2.9l5 1.3",
] as const;

/** 塗りで描く部品 */
export const MARK_FILLS = [
  // 蓋のつまみ
  "M27.6 10.6a2.4 2.4 0 0 1 4.8 0Z",
  // 落ちる雫
  "M50 42.5c1.3 1.9 2.1 3.2 2.1 4.3a2.1 2.1 0 0 1-4.2 0c0-1.1.8-2.4 2.1-4.3Z",
] as const;
