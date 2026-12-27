import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const mark = read("src/lib/ranbikiMark.ts");

test("アイコンの版が manifest と Service Worker でそろっている", () => {
  const version = /ICON_VERSION = "([^"]+)"/.exec(mark)[1];
  for (const { src } of JSON.parse(read("public/manifest.json")).icons) assert.ok(src.endsWith(`?v=${version}`), src);
  const urls = read("public/sw.js").match(/\/(icons\/\d+|ranbiki\.svg)[^"]*/g);
  assert.ok(urls.length >= 4);
  for (const url of urls.filter((u) => u !== "/icons/")) assert.ok(url.endsWith(`?v=${version}`), url);
});

test("マークの色が SVG ファイルと定義でそろっている", () => {
  for (const file of ["public/ranbiki.svg", "src/app/icon.svg"]) {
    for (const [, color] of mark.matchAll(/(?:from|via|to): "(#\w+)"/g)) assert.ok(read(file).includes(color), `${file} ${color}`);
  }
});
