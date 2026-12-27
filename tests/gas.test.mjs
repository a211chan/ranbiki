// scripts/gas/Code.gs を、スプレッドシートを真似た最小の環境で動かす（Google には接続しない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const CODE = readFileSync(new URL("../scripts/gas/Code.gs", import.meta.url), "utf8");
const TOKEN = "t".repeat(32);

class Sheet {
  constructor(id, name, rows = []) {
    Object.assign(this, { id, name, rows });
  }
  getSheetId() { return this.id; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getMaxRows() { return 1000; }
  setFrozenRows() {}
  deleteRow(r) { this.rows.splice(r - 1, 1); }
  getRange(r, c, h = 1, w = 1) {
    return {
      setNumberFormat() {},
      getValue: () => this.rows[r - 1]?.[c - 1] ?? "",
      // 本物と同じく、文字列の印として付けた先頭の ' は値に含めない
      getValues: () => Array.from({ length: h }, (_, i) => this.rows[r - 1 + i].slice(c - 1, c - 1 + w)
        .map((v) => (typeof v === "string" ? v.replace(/^'/, "") : v))),
      setValues: (v) => v.forEach((row, i) => { this.rows[r - 1 + i] = [...row]; }),
    };
  }
}

class Book {
  constructor(sheets = []) { this.sheets = sheets; this.next = 100; }
  getSheets() { return this.sheets; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) ?? null; }
  insertSheet(n) { const s = new Sheet(this.next++, n); this.sheets.push(s); return s; }
}

function setup({ main = new Book(), others = {}, props = {}, locked = false } = {}) {
  const all = { TOKEN, ...props };
  const logs = [];
  const ctx = vm.createContext({
    console: { error() {}, log: (m) => logs.push(m) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => all[k] ?? null, getProperties: () => ({ ...all }), setProperty: (k, v) => { all[k] = v; },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !locked, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => main, openById: (id) => others[id], flush() {} },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ setMimeType: () => t }) },
  });
  vm.runInContext(CODE, ctx);
  return { main, props: all, logs, setup: ctx.setup, call: (body) => JSON.parse(ctx.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } })) };
}

const row = (id, extra = {}) => ({ id, kind: "保存", category: "AI", score: 90, title: `記事${id}`, hook: "", summary: "", source: "S", published: "", url: "https://example.com", ...extra });
const send = (groups, token = TOKEN) => ({ version: 1, token, groups });

test("トークンが違う・無い・JSONでない要求は何も書かない", () => {
  const { main, call } = setup();
  assert.equal(call(send([{ book: "main", tab: "AI", rows: [row("a")] }], "x".repeat(32))).error, "unauthorized");
  assert.equal(call({ groups: [] }).error, "unauthorized");
  assert.equal(call("{").error, "bad_request");
  assert.equal(setup({ props: { TOKEN: "" } }).call(send([], "")).error, "unauthorized");
  assert.equal(main.sheets.length, 0);
});

test("カテゴリごとのタブを作り、見出しの下に追記する", () => {
  const { main, call } = setup();
  const res = call(send([{ book: "main", tab: "AI", rows: [row("a")] }, { book: "main", tab: "開発", rows: [row("b"), row("c")] }]));
  assert.deepEqual(res.groups.map((g) => [g.tab, g.appended, g.ids]), [["AI", 1, ["a"]], ["開発", 2, ["b", "c"]]]);
  assert.equal(main.sheets[1].rows.length, 3);
});

test("同じ記事を送り直しても増えず、受け取り済みと答える（カテゴリが変わっても）", () => {
  const { main, call } = setup();
  call(send([{ book: "main", tab: "AI", rows: [row("a")] }]));
  const res = call(send([{ book: "main", tab: "開発", rows: [row("a")] }]));
  assert.deepEqual([res.groups[0].appended, res.groups[0].ids], [0, ["a"]]);
  assert.equal(main.getSheetByName("AI").rows.length, 2);
  assert.equal(main.getSheetByName("開発").rows.length, 1);
});

test("タブを改名しても、番号で見つけて同じタブに追記する", () => {
  const { main, call } = setup();
  const { sheet_id } = call(send([{ book: "main", tab: "AI", rows: [row("a")] }])).groups[0];
  main.sheets[0].name = "生成AI";
  const res = call(send([{ book: "main", tab: "AI", sheet_id, rows: [row("b")] }]));
  assert.equal(res.groups[0].tab, "生成AI");
  assert.equal(main.sheets.length, 1);
});

test("数式になる文字列は、文字列として書く", () => {
  const { main, call } = setup();
  call(send([{ book: "main", tab: "AI", rows: [row("a", { title: '=IMPORTXML("https://evil.example")' })] }]));
  assert.ok(main.sheets[0].rows[1][5].startsWith("'="));
});

test("ブックを分けられる。未登録のブックだけが失敗し、ほかは書ける", () => {
  const second = new Book();
  const { main, call } = setup({ others: { ID2: second }, props: { BOOK_media: "ID2" } });
  const res = call(send([
    { book: "media", tab: "映像", rows: [row("a")] },
    { book: "nope", tab: "X", rows: [row("b")] },
    { book: "main", tab: "AI", rows: [row("c")] },
  ]));
  assert.equal(second.sheets[0].rows.length, 2);
  assert.equal(res.groups[1].error, "unknown_book");
  assert.equal(main.sheets.length, 1);
});

test("同じ名前の別用途のタブには書き込まない", () => {
  const main = new Book([new Sheet(0, "AI", [["家計簿"]])]);
  assert.equal(setup({ main }).call(send([{ book: "main", tab: "AI", rows: [row("a")] }])).groups[0].error, "tab_in_use");
  assert.equal(main.sheets[0].rows.length, 1);
});

test("ほかの処理が使用中なら書かずに返す", () => {
  assert.equal(setup({ locked: true }).call(send([])).error, "busy");
});

test("setup はトークンを用意し、2回目は変えない。トークンはログに出さない", () => {
  const s = setup({ props: { TOKEN: "" } });
  s.setup();
  const { TOKEN: token } = s.props;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(!s.logs.join().includes(token));
  s.setup();
  assert.equal(s.props.TOKEN, token);
});

test("権限を、スクリプトを置いたスプレッドシートだけに絞る", () => {
  assert.match(CODE, /^\/\*\*(?:(?!\*\/)[\s\S])*\n \* @OnlyCurrentDoc\n \*\//);
});

test("上限を超えたら、タブをまたいで古い記事から消す", () => {
  const { main, call } = setup();
  const long = { summary: "あ".repeat(1000) };
  const many = (p) => Array.from({ length: 35 }, (_, i) => row(`${p}${i}`, long));
  assert.equal(call(send([{ book: "main", tab: "AI", rows: many("a") }, { book: "main", tab: "開発", rows: many("b") }])).notebook, "ok");
  const [ai, dev] = main.sheets;
  assert.deepEqual([ai.rows.length, dev.rows.length], [36, 36]); // 上限内なら何も消さない
  ai.rows.slice(1).forEach((r, i) => { r[1] = new Date(2026, 0, 1 + i); });
  dev.rows.slice(1).forEach((r, i) => { r[1] = new Date(2026, 5, 1 + i); });
  const res = call(send([{ book: "main", tab: "開発", rows: many("c") }]));
  assert.equal(res.groups[0].ids.length, 35);
  const ids = (s) => s.rows.slice(1).map((r) => r[0]);
  assert.deepEqual(ids(dev), [...many("b"), ...many("c")].map((r) => r.id));
  assert.ok(ids(ai).length > 0 && ids(ai).length < 35);
  assert.equal(ids(ai).at(-1), "a34");
  assert.deepEqual(ids(ai), many("a").map((r) => r.id).slice(-ids(ai).length));
});

test("別の用途のタブの行は消さない", () => {
  const memo = new Sheet(0, "メモ", [["家計簿"], ["x".repeat(90000)]]);
  const { call } = setup({ main: new Book([memo]) });
  assert.equal(call(send([{ book: "main", tab: "AI", rows: [row("a")] }])).notebook, "ok");
  assert.equal(memo.rows.length, 2);
});

test("上限の調整に失敗しても、追記した記事は受け取り済みと答える", () => {
  const { main, call } = setup({ props: { BOOK_media: "NONE" } });
  const res = call(send([{ book: "main", tab: "AI", rows: [row("a")] }]));
  assert.deepEqual([res.ok, res.notebook, res.groups[0].ids], [true, "failed", ["a"]]);
  assert.equal(main.sheets[0].rows.length, 2);
});
