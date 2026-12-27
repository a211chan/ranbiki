#!/usr/bin/env python3
"""
プッシュ通知（Web Push）。通知を受け取りたい端末だけが設定画面から登録する。

    python3 scripts/notify.py test <端末ID>   # テスト通知を送る（設定画面の「テスト通知」から呼ぶ）
    python3 scripts/notify.py digest          # まとめ通知の時刻が来た端末に送る（schedule.py tick から呼ぶ）

種類は5つ。端末ごとに受け取るものを選ぶ（data/push_subscriptions.json の prefs）。
  - morning / noon / evening … 朝・昼・夜の自動更新が終わったとき（失敗したときも知らせる）
  - follow                   … 自動更新で、フォロー中のサイトに新着があったとき（無ければ送らない）
  - digest                   … 1日1回、決めた時刻に「今日のまとめ」（digestTime: "HH:MM"）

データ（すべて Git管理外）:
  data/push_keys.json          … VAPID鍵（送り元を証明する鍵。アプリが初回に作る・本人のみ読み書き可）
  data/push_subscriptions.json … 通知を受け取る端末と、端末ごとの設定（アプリが書く）
  data/push_state.json         … まとめを送った日（このスクリプトが書く）

送信には pywebpush が必要（requirements.txt）。無い・鍵が無いときは何もしない（取得には影響させない）。
"""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RANBIKI_DATA_DIR") or ROOT / "data")
KEYS_FILE = DATA_DIR / "push_keys.json"
SUBS_FILE = DATA_DIR / "push_subscriptions.json"
STATE_FILE = DATA_DIR / "push_state.json"
ARTICLES_FILE = DATA_DIR / "articles.json"
USER_STATE_FILE = DATA_DIR / "user_state.json"
SCHEDULE_FILE = DATA_DIR / "schedule.json"
READER_FILE = DATA_DIR / "reader.json"
WATCH_FILE = DATA_DIR / "watchlist.json"

SLOT_LABEL = {"morning": "朝", "noon": "昼", "evening": "夜"}
# まとめの時刻からこれ以上遅れたら、その日は送らない（スリープ明けに古いまとめを出さない）
DIGEST_MAX_DELAY = timedelta(hours=3)
# 届かなかったときにプッシュサービスが保持する時間（秒）
TTL_SLOT = 3 * 3600
TTL_DIGEST = 6 * 3600
# VAPID の連絡先（プッシュサービスが問題時に連絡する先）。mailto:メールアドレス か https://ホスト名（パス無し）。
# .env.local の RANBIKI_PUSH_CONTACT で自分のメールアドレスに変えられる
DEFAULT_CONTACT = "https://a211chan.github.io"


def log(msg: str) -> None:
    print(f"[notify] {msg}", flush=True)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, data) -> None:
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def now_local() -> datetime:
    return datetime.now().astimezone()


def subscriptions() -> list[dict]:
    data = load_json(SUBS_FILE, {})
    subs = data.get("subscriptions") if isinstance(data, dict) else None
    return [s for s in subs or [] if isinstance(s, dict) and s.get("endpoint") and s.get("keys")]


def remove_subscriptions(ids: set[str]) -> None:
    """届かなくなった端末（購読の取り消し・期限切れ）を外す。アプリと同時に書かないよう読み直してから書く"""
    if not ids:
        return
    data = load_json(SUBS_FILE, {})
    if not isinstance(data, dict):
        return
    before = data.get("subscriptions") or []
    data["subscriptions"] = [s for s in before if s.get("id") not in ids]
    write_json(SUBS_FILE, data)
    log(f"届かなくなった端末を{len(before) - len(data['subscriptions'])}台外しました")


# ---------------------------------------------------------------- 送信


def send(subs: list[dict], payload: dict, ttl: int) -> dict[str, str]:
    """端末ごとの結果（ok / gone / error: ...）を返す"""
    if not subs:
        return {}
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        log("pywebpush が入っていないため送れません（pip install -r requirements.txt）")
        return {s.get("id", "?"): "error: pywebpush 未インストール" for s in subs}
    keys = load_json(KEYS_FILE, {})
    private_key = keys.get("privateKey") if isinstance(keys, dict) else None
    if not private_key:
        log("VAPID鍵がありません（設定画面で通知を一度オンにすると作られます）")
        return {s.get("id", "?"): "error: 鍵がありません" for s in subs}
    try:
        from fetch_news import load_env  # .env.local の RANBIKI_PUSH_CONTACT を読む

        load_env()
    except Exception:  # noqa: BLE001
        pass
    contact = os.environ.get("RANBIKI_PUSH_CONTACT", "").strip() or DEFAULT_CONTACT

    results: dict[str, str] = {}
    gone: set[str] = set()
    body = json.dumps(payload, ensure_ascii=False)
    for sub in subs:
        sid = str(sub.get("id", "?"))
        try:
            webpush(
                subscription_info={"endpoint": sub["endpoint"], "keys": sub["keys"]},
                data=body,
                vapid_private_key=private_key,
                # pywebpush は claims に aud・exp を書き足すので、毎回新しい dict を渡す
                vapid_claims={"sub": contact},
                ttl=ttl,
                headers={"Urgency": "normal"},
                timeout=15,
            )
            results[sid] = "ok"
        except WebPushException as e:
            status = getattr(getattr(e, "response", None), "status_code", None)
            if status in (404, 410):
                gone.add(sid)
                results[sid] = "gone"
            else:
                results[sid] = f"error: HTTP {status}" if status else f"error: {e}"
                log(f"端末 {sid} に送れませんでした（{results[sid]}）")
        except Exception as e:  # noqa: BLE001 ネットワーク断など。ほかの端末には送り続ける
            results[sid] = f"error: {type(e).__name__}"
            log(f"端末 {sid} に送れませんでした（{type(e).__name__}）")
    remove_subscriptions(gone)
    return results


def wants(sub: dict, kind: str) -> bool:
    prefs = sub.get("prefs") or {}
    return bool(prefs.get(kind))


# ---------------------------------------------------------------- 文面


def read_ids() -> set[str]:
    state = load_json(USER_STATE_FILE, {})
    read = state.get("read") if isinstance(state, dict) else None
    return set(read) if isinstance(read, (dict, list)) else set()


def current_articles() -> list[dict]:
    data = load_json(ARTICLES_FILE, {})
    if not isinstance(data, dict) or data.get("is_dummy"):
        return []
    return [a for a in data.get("articles") or [] if isinstance(a, dict) and a.get("id")]


def top_titles(articles: list[dict], n: int) -> list[str]:
    # フィードと同じ並び（鮮度込みの rank。古い articles.json には無いので score で代用）
    ranked = sorted(articles, key=lambda a: a.get("rank", a.get("score")) or 0, reverse=True)
    return [str(a.get("title", "")).strip() for a in ranked[:n] if a.get("title")]


def clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


def slot_payload(slot: str, result: str, new_ids: list[str]) -> dict:
    label = SLOT_LABEL.get(slot, slot)
    if result == "error":
        return {
            "title": f"{label}の更新に失敗しました",
            "body": "Mac mini の取得ログを確認してください（設定 › 取得ログ）",
            "tag": f"ranbiki-{slot}",
            "url": "/",
        }
    new = [a for a in current_articles() if a["id"] in set(new_ids)]
    if new:
        titles = top_titles(new, 2)
        body = f"新着{len(new)}件 · " + " / ".join(f"「{clip(t, 40)}」" for t in titles)
    else:
        body = "新着はありませんでした"
    return {"title": f"{label}の更新が完了しました", "body": body, "tag": f"ranbiki-{slot}", "url": "/"}


def reader_items() -> list[dict]:
    data = load_json(READER_FILE, {})
    items = data.get("items") if isinstance(data, dict) else None
    return [a for a in items or [] if isinstance(a, dict) and a.get("id")]


def parse_iso(value) -> datetime | None:
    try:
        t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.astimezone()


def new_follow_items(before: set[str]) -> list[dict]:
    """今回の更新で増えた、通知するサイトの記事（新しい順）。

    フォローする前に公開された記事は、登録直後の取り込みでまとめて入るだけなので新着に数えない。
    """
    data = load_json(WATCH_FILE, {})
    sites = data.get("sites") if isinstance(data, dict) else None
    since = {
        s["feed"]: parse_iso(s.get("added_at"))
        for s in sites or []
        if isinstance(s, dict) and s.get("feed") and s.get("notify") is not False
    }
    out = []
    for a in reader_items():
        if a["id"] in before or a.get("feed") not in since:
            continue
        added, published = since[a["feed"]], parse_iso(a.get("published"))
        if added and published and published < added:
            continue
        out.append(a)
    return sorted(out, key=lambda a: str(a.get("published", "")), reverse=True)


def follow_payload(slot: str, items: list[dict]) -> dict:
    feeds = {a.get("feed") for a in items}
    if len(feeds) == 1:
        title = f"{clip(str(items[0].get('source') or 'フォロー中のサイト'), 24)}に新着{len(items)}件"
        lines = [clip(str(a.get("title", "")), 60) for a in items[:3]]
    else:
        title = f"フォロー中の{len(feeds)}サイトに新着{len(items)}件"
        # 投稿の多いサイトで埋まらないよう、まず各サイトの最新を1件ずつ並べる
        latest: dict = {}
        for a in items:
            latest.setdefault(a.get("feed"), a)
        lines = [f"{clip(str(a.get('source', '')), 16)}: {clip(str(a.get('title', '')), 42)}" for a in list(latest.values())[:3]]
    # 回ごとに tag を分け、前の回の通知をまだ見ていなくても消さない
    return {"title": title, "body": "\n".join(lines), "tag": f"ranbiki-follow-{slot}", "url": "/#follow"}


def digest_payload(day: str) -> dict:
    runs = (load_json(SCHEDULE_FILE, {}).get("runs") or {}).get(day) or {}
    done = [r for r in runs.values() if isinstance(r, dict) and r.get("result") in ("ok", "busy")]
    today_ids: set[str] = set()
    for r in runs.values():
        if isinstance(r, dict):
            today_ids.update(r.get("new_ids") or [])
    articles = current_articles()
    seen = read_ids()
    todays = [a for a in articles if a["id"] in today_ids]
    unread = [a for a in todays if a["id"] not in seen]
    head = f"今日の更新{len(done)}回 · 新着{len(todays)}件"
    if unread:
        lines = [f"{i}. {clip(t, 42)}" for i, t in enumerate(top_titles(unread, 3), 1)]
        body = head + "\n" + "\n".join(lines)
    elif todays:
        body = head + "\n今日の新着の注目記事には目を通しています"
    else:
        # 自動更新の記録が無い日（手動取得だけの日など）は、いまの未読の上位を出す
        rest = [a for a in articles if a["id"] not in seen]
        body = "今日は自動更新がありませんでした"
        if rest:
            body += "\n" + "\n".join(f"{i}. {clip(t, 42)}" for i, t in enumerate(top_titles(rest, 3), 1))
    return {"title": "今日のまとめ", "body": body, "tag": "ranbiki-digest", "url": "/"}


# ---------------------------------------------------------------- 呼び出し口


def notify_slot(slot: str, result: str, new_ids: list[str]) -> None:
    """schedule.py から、自動更新の1回が終わったときに呼ぶ"""
    if result not in ("ok", "error"):
        return
    subs = [s for s in subscriptions() if wants(s, slot)]
    if not subs:
        return
    res = send(subs, slot_payload(slot, result, new_ids), TTL_SLOT)
    ok = sum(1 for v in res.values() if v == "ok")
    log(f"{SLOT_LABEL.get(slot, slot)}の更新の通知を{ok}/{len(subs)}台に送りました")


def notify_follow(slot: str, before: set[str]) -> None:
    """schedule.py から、自動更新が成功したときに呼ぶ。before は更新前にフォロー画面にあった記事のID"""
    subs = [s for s in subscriptions() if wants(s, "follow")]
    if not subs:
        return
    items = new_follow_items(before)
    if not items:
        return
    res = send(subs, follow_payload(slot, items), TTL_SLOT)
    ok = sum(1 for v in res.values() if v == "ok")
    log(f"フォローの新着{len(items)}件の通知を{ok}/{len(subs)}台に送りました")


def parse_hm(value) -> tuple[int, int] | None:
    try:
        h, m = str(value).split(":")
        h, m = int(h), int(m)
    except ValueError:
        return None
    return (h, m) if 0 <= h < 24 and 0 <= m < 60 else None


def digest_tick(now: datetime | None = None) -> None:
    """15分ごとに呼ぶ。まとめの時刻を過ぎていて、今日まだ送っていない端末に送る"""
    now = now or now_local()
    day = now.date().isoformat()
    state = load_json(STATE_FILE, {})
    if not isinstance(state, dict):
        state = {}
    sent: dict = state.setdefault("digest_sent", {})
    due = []
    for sub in subscriptions():
        if not wants(sub, "digest") or sent.get(sub.get("id")) == day:
            continue
        hm = parse_hm((sub.get("prefs") or {}).get("digestTime"))
        if not hm:
            continue
        at = now.replace(hour=hm[0], minute=hm[1], second=0, microsecond=0)
        if at <= now <= at + DIGEST_MAX_DELAY:
            due.append(sub)
    if not due:
        return
    res = send(due, digest_payload(day), TTL_DIGEST)
    for sid, r in res.items():
        # 一時的な失敗でも、その日は送り直さない（15分ごとに失敗を繰り返さない）
        if r != "gone":
            sent[sid] = day
    # 外れた端末の記録は消す
    live = {s.get("id") for s in subscriptions()}
    state["digest_sent"] = {k: v for k, v in sent.items() if k in live}
    write_json(STATE_FILE, state)
    ok = sum(1 for v in res.values() if v == "ok")
    log(f"今日のまとめを{ok}/{len(due)}台に送りました")


def test(sub_id: str) -> int:
    subs = [s for s in subscriptions() if s.get("id") == sub_id]
    if not subs:
        print(json.dumps({"ok": False, "message": "この端末は登録されていません"}, ensure_ascii=False))
        return 1
    payload = {
        "title": "Ranbiki のテスト通知",
        "body": "この端末に通知が届くことを確認できました",
        "tag": "ranbiki-test",
        "url": "/",
    }
    r = send(subs, payload, 600).get(sub_id, "error")
    messages = {
        "ok": "送信しました。数秒で届きます",
        "gone": "この端末の登録は無効になっていました。もう一度オンにしてください",
    }
    print(json.dumps({"ok": r == "ok", "message": messages.get(r, f"送れませんでした（{r}）")}, ensure_ascii=False))
    return 0 if r == "ok" else 1


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "test":
        return test(sys.argv[2])
    if len(sys.argv) == 2 and sys.argv[1] == "digest":
        digest_tick()
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
