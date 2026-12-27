import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RELEASE } from "../src/lib/release.ts";

test("画面に出す番号が package.json・package-lock.json とそろっている", () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
  assert.equal(read("package.json").version, RELEASE.version);
  assert.equal(read("package-lock.json").version, RELEASE.version);
});
