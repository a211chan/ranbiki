/**
 * Ranbiki → Google スプレッドシートの受け口（Google Apps Script のウェブアプリ）。
 * 記録用スプレッドシートの「拡張機能 › Apps Script」に貼り付けて使う。手順は docs/sheet-sync.md。
 *
 * スクリプト プロパティ:
 *   TOKEN      … Mac mini の RANBIKI_SHEET_SYNC_TOKEN と同じ値（必須・32文字以上）
 *   BOOK_<名前> … notebook_map.json の book に書いた名前と、スプレッドシートID の対応。
 *                 main は省略でき、このスクリプトを置いたスプレッドシートになる
 *
 * TOKEN は、エディタで setup を1回実行すると自動で入る。
 *
 * 最後の行の印は、求める権限を「このスクリプトを置いたスプレッドシートだけ」に絞る。
 * Google の「高度な保護機能」を使うアカウントでも動く。BOOK_<名前> でブックを分けるときだけ、この印を消して承認し直す。
 *
 * @OnlyCurrentDoc
 */
var HEADERS = ["ID", "追加日時", "区分", "カテゴリ", "関心度", "タイトル", "注目ポイント", "要約", "配信元", "公開日時", "URL"];
// 1ブックに残す文字数の上限。NotebookLM のスプレッドシートは1ファイル10万トークンまで（タブは合算）で、
// 日本語の1文字を1.25トークンと多めに見積もった値
var MAX_CHARS = 80000;

/** 最初に1回、エディタから実行する。トークンを用意する（すでにあれば変えない） */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("TOKEN")) {
    props.setProperty("TOKEN", (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ""));
  }
  // トークンはログに残さない
  console.log("準備ができました。トークンは「プロジェクトの設定 › スクリプト プロパティ」の TOKEN にあります");
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: "bad_request" });
  }
  var token = PropertiesService.getScriptProperties().getProperty("TOKEN");
  if (!token || token.length < 32 || !body || !sameText_(String(body.token || ""), token)) {
    return reply_({ ok: false, error: "unauthorized" });
  }
  if (!Array.isArray(body.groups)) return reply_({ ok: false, error: "bad_request" });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return reply_({ ok: false, error: "busy" });
  try {
    var books = {};
    var results = body.groups.map(function (group) {
      try {
        return appendGroup_(books, group);
      } catch (err) {
        console.error(err);
        return { error: err && err.code ? err.code : "failed" };
      }
    });
    SpreadsheetApp.flush();
    // 追記は済んでいるので、ここで失敗しても記事は受け取り済みと答える
    var notebook = "ok";
    try {
      var names = Object.keys(PropertiesService.getScriptProperties().getProperties())
        .filter(function (key) { return key.indexOf("BOOK_") === 0 && key !== "BOOK_main"; })
        .map(function (key) { return key.slice(5); });
      ["main"].concat(names).forEach(function (name) {
        trimBook_((books[name] || openBook_(name)).file);
      });
      SpreadsheetApp.flush();
    } catch (err) {
      console.error(err);
      notebook = "failed";
    }
    return reply_({ ok: true, groups: results, notebook: notebook });
  } catch (err) {
    console.error(err);
    return reply_({ ok: false, error: "failed" });
  } finally {
    lock.releaseLock();
  }
}

/** 1つのカテゴリの記事をタブに追記する。すでにブックのどこかのタブにある ID は書かずに「受け取り済み」と答える */
function appendGroup_(books, group) {
  var name = String(group.book || "main");
  var book = books[name] || (books[name] = openBook_(name));
  var sheet = findSheet_(book.file, group);
  var fresh = [];
  var ids = [];
  (group.rows || []).forEach(function (row) {
    var id = String(row.id);
    ids.push(id);
    if (book.ids[id]) return;
    book.ids[id] = true;
    fresh.push([
      id, new Date(), row.kind, row.category, row.score, row.title, row.hook, row.summary, row.source, row.published, row.url,
    ].map(cell_));
  });
  if (fresh.length) {
    var start = sheet.getLastRow() + 1;
    var missing = start + fresh.length - 1 - sheet.getMaxRows();
    if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
    sheet.getRange(start, 1, fresh.length, HEADERS.length).setValues(fresh);
  }
  return { sheet_id: sheet.getSheetId(), tab: sheet.getName(), ids: ids, appended: fresh.length };
}

function openBook_(name) {
  var id = PropertiesService.getScriptProperties().getProperty("BOOK_" + name);
  var file = id ? SpreadsheetApp.openById(id) : name === "main" ? SpreadsheetApp.getActiveSpreadsheet() : null;
  if (!file) throw { code: "unknown_book" };
  var ids = {};
  file.getSheets().forEach(function (sheet) {
    var last = sheet.getLastRow();
    if (last < 2 || !isOurs_(sheet)) return;
    sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
      if (r[0] !== "") ids[String(r[0])] = true;
    });
  });
  return { file: file, ids: ids };
}

/**
 * NotebookLM が読める大きさに収める。新しい順に上限まで残し、それより古い記事の行を消す。
 * 消した記事も Mac mini の data/sync_archive.jsonl には残る
 */
function trimBook_(file) {
  var rows = [];
  file.getSheets().forEach(function (sheet) {
    var last = sheet.getLastRow();
    if (last < 2 || !isOurs_(sheet)) return;
    sheet.getRange(2, 1, last - 1, HEADERS.length).getValues().forEach(function (r, i) {
      if (r[0] === "") return;
      // 追加日時は文字列にすると長く数えすぎるので、20字とみなす
      rows.push({ sheet: sheet, row: i + 2, at: new Date(r[1]).getTime(), chars: String(r[0]).length + 20 + r.slice(2).join(" ").length });
    });
  });
  rows.sort(function (a, b) { return b.at - a.at; });
  var chars = 0;
  rows
    .filter(function (r) { return (chars += r.chars) > MAX_CHARS; })
    .sort(function (a, b) { return b.row - a.row; }) // 下から消して、残りの行番号をずらさない
    .forEach(function (r) { r.sheet.deleteRow(r.row); });
}

/** シート番号 → タブ名の順に探す（タブを改名しても番号は変わらない）。無ければ作る */
function findSheet_(file, group) {
  var sheets = file.getSheets();
  var sheet = null;
  if (typeof group.sheet_id === "number") {
    sheet = sheets.filter(function (s) { return s.getSheetId() === group.sheet_id; })[0] || null;
  }
  var tab = String(group.tab || "その他");
  sheet = sheet || file.getSheetByName(tab) || file.insertSheet(tab, sheets.length);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    // ID は数字だけのこともあるので、数値に変えられないよう文字列として扱う
    sheet.getRange("A:A").setNumberFormat("@");
  } else if (!isOurs_(sheet)) {
    throw { code: "tab_in_use" }; // 同じ名前の、別の用途のタブには書き込まない
  }
  return sheet;
}

function isOurs_(sheet) {
  return sheet.getLastRow() > 0 && sheet.getRange(1, 1).getValue() === HEADERS[0];
}

/** 記事の文字列が数式として実行されないようにする（=、+、-、@ で始まるものは先頭に ' を付けて文字列にする） */
function cell_(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "string" && /^[=+\-@']/.test(value) ? "'" + value : value;
}

/** 途中で打ち切らずに比べる（一致した長さを応答時間から推測されないように） */
function sameText_(a, b) {
  var diff = a.length ^ b.length;
  for (var i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
