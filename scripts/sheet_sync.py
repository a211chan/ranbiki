#!/usr/bin/env python3
"""
スプレッドシートへの差分同期（1日1回・任意）。

    python3 scripts/sheet_sync.py run            # 今すぐ同期する
    python3 scripts/sheet_sync.py run --dry-run  # 送らずに、追記される記事だけ表示する
    python3 scripts/sheet_sync.py status         # 直近の結果を表示する

保存した記事と、関心度85以上の記事（フィードとフォロー中のサイト）のうち、まだ送っていないものを
Google Apps Script（GAS）のウェブアプリへ JSON で POST し、カテゴリ別のタブに追記してもらう。
受け側のコードは scripts/gas/Code.gs、設定の手順は docs/sheet-sync.md。

.env.local に次の2つがあるときだけ動く（無ければ何もしない）:
  RANBIKI_SHEET_SYNC_URL    … ウェブアプリのURL（https://script.google.com/…/exec）
  RANBIKI_SHEET_SYNC_TOKEN  … 受け側と同じ合言葉（32文字以上）
  RANBIKI_SHEET_SYNC_TIME   … 同期する時刻 HH:MM（省略時 22:00）

データ（すべて Git管理外）:
  data/sync_state.json   … 送り終えた記事のIDと直近の結果
  data/sync_archive.jsonl … 送った記事の全件の記録（1行1記事。シートからは古い記事が消えるため）
  data/notebook_map.json … カテゴリ → ブック・タブの対応（手で編集してよい）

schedule.py の15分ごとの確認から、取得とは別の処理として呼ばれる。アプリの画面はこの処理を待たない。
"""
from __future__ import annotations

import fcntl
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit

from categories import category_labels, load_categories

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RANBIKI_DATA_DIR") or ROOT / "data")
STATE_FILE = DATA_DIR / "sync_state.json"
ARCHIVE_FILE = DATA_DIR / "sync_archive.jsonl"
MAP_FILE = DATA_DIR / "notebook_map.json"
LOCK_FILE = DATA_DIR / ".sync.lock"
ARTICLES_FILE = DATA_DIR / "articles.json"
READER_FILE = DATA_DIR / "reader.json"
USER_STATE_FILE = DATA_DIR / "user_state.json"

MIN_SCORE = 85  # src/lib/interest.ts の「85+」と同じ
DEFAULT_TIME = "22:00"
CHUNK = 50  # 1回の POST で送る記事数
TIMEOUT = 45  # 1回の POST の待ち時間（秒）
RUN_LIMIT = 180  # 1回の同期全体の上限（秒）。残りは次回に送る
MAX_ATTEMPTS = 3  # 失敗した日にやり直す回数
RETRY_AFTER = timedelta(minutes=30)
KEEP_DAYS = 180  # 候補から消えて久しい記事の「送信済み」を忘れるまでの日数
MIN_TOKEN = 32
# トークンを送ってよい相手と、応答の受け取りで移動してよい先（GAS は応答を後者へのリダイレクトで返す）
POST_HOSTS = {"script.google.com"}
REDIRECT_HOSTS = POST_HOSTS | {"script.googleusercontent.com"}


class SyncError(Exception):
    """画面と記録に出してよい、短い失敗の理由"""


def log(msg: str) -> None:
    print(f"[sync] {msg}", flush=True)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


# ---------------------------------------------------------------- 設定


def config() -> tuple[str, str] | None:
    """(URL, トークン)。どちらも未設定なら None（同期を使わない）"""
    url = os.environ.get("RANBIKI_SHEET_SYNC_URL", "").strip()
    token = os.environ.get("RANBIKI_SHEET_SYNC_TOKEN", "").strip()
    if not url and not token:
        return None
    if not url or not token:
        raise SyncError("URL とトークンの両方を設定してください")
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in POST_HOSTS or not parts.path.endswith("/exec"):
        raise SyncError("URL は https://script.google.com/…/exec の形にしてください")
    if len(token) < MIN_TOKEN:
        raise SyncError(f"トークンは{MIN_TOKEN}文字以上にしてください")
    return url, token


def sync_minutes() -> int:
    value = os.environ.get("RANBIKI_SHEET_SYNC_TIME", "").strip() or DEFAULT_TIME
    m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", value)
    if not m:
        log(f"RANBIKI_SHEET_SYNC_TIME が正しくないため {DEFAULT_TIME} を使います")
        return 22 * 60
    return int(m[1]) * 60 + int(m[2])


# ---------------------------------------------------------------- 候補


def candidates() -> dict[str, dict]:
    """同期の対象（記事ID → 記事）。保存した記事は保存時点の内容を使う"""
    out: dict[str, dict] = {}

    def add(items, saved: bool) -> None:
        for a in items if isinstance(items, list) else []:
            if not isinstance(a, dict) or not a.get("id") or not a.get("title") or not a.get("url"):
                continue
            score = a.get("score")
            if saved or (isinstance(score, (int, float)) and score >= MIN_SCORE):
                out[str(a["id"])] = {**a, "_saved": saved}

    def obj(path: Path) -> dict:
        data = load_json(path, {})
        return data if isinstance(data, dict) else {}

    feed = obj(ARTICLES_FILE)
    if not feed.get("is_dummy"):
        add(feed.get("articles"), False)
    add(obj(READER_FILE).get("items"), False)
    add(obj(USER_STATE_FILE).get("saved"), True)
    return out


def local_time(value) -> str:
    try:
        t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return ""
    return t.astimezone().strftime("%Y-%m-%d %H:%M")


def row(article: dict, label: str) -> dict:
    return {
        "id": str(article["id"]),
        "kind": "保存" if article["_saved"] else "高関心",
        "category": label,
        "score": article.get("score", ""),
        "title": str(article["title"]),
        "hook": str(article.get("hook") or ""),
        "summary": str(article.get("summary") or ""),
        "source": str(article.get("source") or ""),
        "published": local_time(article.get("published")),
        "url": str(article["url"]),
    }


# ---------------------------------------------------------------- カテゴリ → ブック・タブ


def load_map() -> dict:
    """手で編集するファイルなので、壊れていたら上書きせずに止める"""
    try:
        data = json.loads(MAP_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        data = {}
    except (OSError, ValueError) as e:
        raise SyncError("notebook_map.json を読めません（JSON の書き方を確認してください）") from e
    if not isinstance(data, dict):
        raise SyncError("notebook_map.json の形が正しくありません")
    data.setdefault("version", 1)
    data.setdefault("default_book", "main")
    for key in ("categories", "aliases"):
        if not isinstance(data.setdefault(key, {}), dict):
            raise SyncError(f"notebook_map.json の {key} の形が正しくありません")
    if any(not isinstance(v, dict) for v in data["categories"].values()):
        raise SyncError("notebook_map.json の categories の形が正しくありません")
    return data


def tab_name(label: str) -> str:
    # シート名に使えない文字を除く。先頭・末尾の ' も使えない
    return re.sub(r"[\[\]*?:/\\]", " ", label).strip(" '")[:80] or "その他"


def destination(mapping: dict, category: str, labels: dict[str, str]) -> tuple[str, dict]:
    """カテゴリの送り先。初めてのカテゴリは、いまの表示名をタブ名にして対応表に加える。

    対応表はカテゴリの id で引き、一度決めたタブは表示名が変わっても使い続ける。
    id ごと変わったときは aliases（新しい id → 元の id）で元のタブにまとめられる。
    """
    key = str(mapping["aliases"].get(category) or category)
    entry = mapping["categories"].setdefault(key, {})
    if not entry.get("tab"):
        entry["tab"] = tab_name(labels.get(key) or labels.get(category) or "その他")
    if not entry.get("book"):
        entry["book"] = mapping["default_book"]
    return key, entry


def group_payload(entry: dict, rows: list[dict]) -> dict:
    group = {"book": entry["book"], "tab": entry["tab"], "rows": rows}
    # シートの番号は、同じブックに送るときだけ有効（ブックを分けたら、名前で探し直す・作る）
    resolved = entry.get("resolved")
    if isinstance(resolved, dict) and resolved.get("book") == entry["book"] and resolved.get("sheet_id") is not None:
        group["sheet_id"] = resolved["sheet_id"]
    return group


# ---------------------------------------------------------------- 送信


class _Redirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parts = urlsplit(newurl)
        if parts.scheme != "https" or parts.hostname not in REDIRECT_HOSTS:
            raise SyncError("ウェブアプリが想定外の場所へ移動しました（公開範囲の設定を確認してください）")
        # 302 は本文なしの GET になるので、トークンは移動先へ送られない
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def post(url: str, payload: dict) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": "ranbiki-sheet-sync"},
        method="POST",
    )
    try:
        with urllib.request.build_opener(_Redirects).open(req, timeout=TIMEOUT) as res:
            body = res.read(2_000_000)
    except urllib.error.HTTPError as e:
        raise SyncError(f"ウェブアプリがエラーを返しました（HTTP {e.code}）") from e
    except (urllib.error.URLError, OSError) as e:
        raise SyncError("ウェブアプリに接続できませんでした") from e
    try:
        data = json.loads(body)
    except ValueError as e:
        # 公開範囲が「全員」でないとログイン画面、スクリプトの異常ではエラー画面の HTML が返る
        raise SyncError("ウェブアプリの応答が正しくありません（公開範囲とデプロイを確認してください）") from e
    if not isinstance(data, dict):
        raise SyncError("ウェブアプリの応答が正しくありません")
    return data


ERRORS = {
    "unauthorized": "トークンが一致しません",
    "busy": "シートがほかの処理で使用中でした",
    "unknown_book": "ブックがウェブアプリに登録されていません",
    "tab_in_use": "同じ名前の別のタブがあります",
}


def error_text(code) -> str:
    return ERRORS.get(str(code), "ウェブアプリで処理できませんでした")


def archive(rows: list[dict], now: datetime) -> None:
    if not rows:
        return
    with ARCHIVE_FILE.open("a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({"synced_at": now.isoformat(timespec="seconds"), **r}, ensure_ascii=False) + "\n")


def send_all(url: str, token: str, pending: list[dict], mapping: dict, state: dict, now: datetime,
             sender: Callable[[str, dict], dict]) -> tuple[int, list[str]]:
    """分けて送り、受け側が受け取ったと答えた記事だけを送信済みにする。1回ごとに保存する"""
    labels = category_labels(load_categories())
    sent, errors = 0, []
    deadline = time.monotonic() + RUN_LIMIT
    # 送る記事が無くても、前回シートを上限に収められていなければ、空の要求でやり直してもらう
    for i in range(0, len(pending) or 1, CHUNK):
        if time.monotonic() > deadline:
            errors.append("時間がかかったため、残りは次回に送ります")
            break
        chunk = pending[i : i + CHUNK]
        by_key: dict[str, tuple[dict, list[dict]]] = {}
        for a in chunk:
            category = str(a.get("category") or "other")
            key, entry = destination(mapping, category, labels)
            by_key.setdefault(key, (entry, []))[1].append(row(a, labels.get(category, entry["tab"])))
        groups = list(by_key.values())
        reply = sender(url, {"version": 1, "token": token, "groups": [group_payload(e, r) for e, r in groups]})
        if reply.get("ok") is not True:
            raise SyncError(error_text(reply.get("error")))
        state["notebook_stale"] = reply.get("notebook") == "failed"
        results = reply.get("groups")
        if not isinstance(results, list) or len(results) != len(groups):
            raise SyncError("ウェブアプリの応答が正しくありません")
        for (entry, rows), result in zip(groups, results):
            if not isinstance(result, dict) or result.get("error"):
                errors.append(f"{entry['tab']}: {error_text((result or {}).get('error') if isinstance(result, dict) else None)}")
                continue
            if isinstance(result.get("sheet_id"), int):
                entry["resolved"] = {"book": entry["book"], "sheet_id": result["sheet_id"]}
            # タブがシート側で改名されていたら、対応表もその名前に合わせる
            if isinstance(result.get("tab"), str) and result["tab"]:
                entry["tab"] = result["tab"]
            accepted = {str(x) for x in result.get("ids") or []}
            taken = [r for r in rows if r["id"] in accepted]
            archive(taken, now)
            for r in taken:
                state["synced"][r["id"]] = now.isoformat(timespec="seconds")
            sent += len(taken)
        write_json(MAP_FILE, mapping)
        write_json(STATE_FILE, state)
    if state.get("notebook_stale"):
        errors.append("シートを NotebookLM の上限に収められませんでした")
    return sent, errors


# ---------------------------------------------------------------- 実行


def load_state() -> dict:
    # 壊れていても止めない: 受け側もIDで重複を見るので、送り直しても二重にはならない
    data = load_json(STATE_FILE, {})
    if not isinstance(data, dict):
        data = {}
    if not isinstance(data.get("synced"), dict):
        data["synced"] = {}
    data["version"] = 1
    return data


def prune(state: dict, live: set[str], now: datetime) -> None:
    cutoff = (now - timedelta(days=KEEP_DAYS)).isoformat(timespec="seconds")
    state["synced"] = {k: v for k, v in state["synced"].items() if k in live or str(v) >= cutoff}


def run(now: datetime | None = None, sender: Callable[[str, dict], dict] = post) -> dict:
    """1回同期し、結果（last_run）を記録して返す"""
    now = now or datetime.now().astimezone()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with open(LOCK_FILE, "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            log("別の同期が実行中です")
            return {"result": "busy"}
        state = load_state()
        today = now.date().isoformat()
        last = state.get("last_run") if isinstance(state.get("last_run"), dict) else {}
        attempts = (last.get("attempts", 0) if last.get("date") == today else 0) + 1
        sent, message = 0, ""
        before = len(state["synced"])
        try:
            conf = config()
            if not conf:
                raise SyncError("同期先が設定されていません")
            found = candidates()
            prune(state, set(found), now)
            before = len(state["synced"])
            pending = [a for k, a in found.items() if k not in state["synced"]]
            if pending or state.get("notebook_stale"):
                sent, errors = send_all(*conf, pending, load_map(), state, now, sender)
                if not errors and sent < len(pending):
                    errors.append(f"{len(pending) - sent}件が受け取られませんでした")
                message = " / ".join(errors)
        except SyncError as e:
            sent, message = len(state["synced"]) - before, str(e)
        except Exception as e:  # noqa: BLE001 想定外の失敗も記録に残す（トークンを含み得る詳細は出さない）
            sent, message = len(state["synced"]) - before, f"想定外のエラー（{type(e).__name__}）"
        result = {
            "date": today,
            "at": now.isoformat(timespec="seconds"),
            "result": "error" if message else "ok",
            "sent": sent,
            "attempts": attempts,
            "message": message,
        }
        state["last_run"] = result
        write_json(STATE_FILE, state)
    log(f"失敗: {message}（送信済み {sent} 件）" if message else f"{sent} 件を追記しました")
    return result


def is_due(now: datetime, last: dict) -> bool:
    if now.hour * 60 + now.minute < sync_minutes():
        return False
    if last.get("date") != now.date().isoformat():
        return True
    if last.get("result") == "ok" or last.get("attempts", 0) >= MAX_ATTEMPTS:
        return False
    try:
        return now - datetime.fromisoformat(str(last.get("at"))) >= RETRY_AFTER
    except (ValueError, TypeError):
        return True


def tick(now: datetime | None = None, sender: Callable[[str, dict], dict] = post) -> dict | None:
    """15分ごとに呼ぶ。設定があり、今日の時刻を過ぎていて、まだ成功していなければ同期する"""
    now = now or datetime.now().astimezone()
    try:
        if config() is None:
            return None
    except SyncError:
        pass  # 設定の誤りは run が記録する
    last = load_state().get("last_run")
    return run(now, sender) if is_due(now, last if isinstance(last, dict) else {}) else None


def main() -> int:
    from fetch_news import load_env

    load_env()
    args = sys.argv[1:]
    if args == ["status"]:
        state = load_state()
        print(json.dumps({"synced": len(state["synced"]), "last_run": state.get("last_run")}, ensure_ascii=False, indent=2))
        return 0
    if args == ["run", "--dry-run"]:
        synced, labels = load_state()["synced"], category_labels(load_categories())
        pending = [a for k, a in candidates().items() if k not in synced]
        for a in pending:
            r = row(a, labels.get(str(a.get("category")), "その他"))
            print(f"{r['kind']}\t{r['category']}\t{r['score']}\t{r['title']}")
        log(f"{len(pending)} 件が対象です（送信はしていません）")
        return 0
    if args == ["run"]:
        return 0 if run()["result"] == "ok" else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
