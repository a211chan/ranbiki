import assert from "node:assert/strict";
import { test } from "node:test";
import { articleHook, interestTier, kanjiScore } from "../src/lib/interest.ts";

test("関心度の境目で段階が変わる", () => {
  const cases = [[100, "feature"], [85, "feature"], [84, "standard"], [65, "standard"], [64, "compact"], [40, "compact"], [39, "line"], [0, "line"]];
  for (const [score, tier] of cases) assert.equal(interestTier(score), tier, `score=${score}`);
});

test("hook があればそのまま使う", () => {
  assert.equal(articleHook({ hook: "注目", summary: "要約。" }), "注目");
});

test("hook が無い記事は要約の最初の1文を40字までで補う", () => {
  assert.equal(articleHook({ summary: "短い1文目。2文目。" }), "短い1文目");
  const long = articleHook({ summary: "あ".repeat(80) });
  assert.equal([...long].length, 40);
  assert.ok(long.endsWith("…"));
  assert.equal(articleHook({ summary: "" }), "");
});

test("印に出す関心度を漢数字にする", () => {
  const cases = [[0, "〇"], [7, "七"], [10, "十"], [19, "十九"], [40, "四十"], [94, "九十四"], [100, "百"]];
  for (const [score, text] of cases) assert.equal(kanjiScore(score), text);
});
