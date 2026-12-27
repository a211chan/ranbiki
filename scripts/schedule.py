#!/usr/bin/env python3
"""
自動更新のスケジューラ（1日3回: 朝・昼・夜）。

    python3 scripts/schedule.py tick          # launchd から15分ごとに呼ぶ。時刻が来ていれば取得を実行
    python3 scripts/schedule.py plan [--force] # 更新時刻を決め直す（通常は1日1回、tick が自動で行う）
    python3 scripts/schedule.py status         # 現在の計画を JSON で表示

更新時刻はアプリを開いた時刻（user_state.json の閲覧記録）から決める。
GEMINI_API_KEY があれば Gemini に閲覧時刻の分布を渡して決めてもらい、
無い・失敗したときは統計（各時間帯で最初に開く時刻の早いほう）から決める。
記録が少ないうちは 7:00 / 12:00 / 18:30 を使う。

計画と実行履歴は data/schedule.json（Git管理外）に保存する。
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RANBIKI_DATA_DIR") or ROOT / "data")
SCHEDULE_FILE = DATA_DIR / "schedule.json"
STATE_FILE = DATA_DIR / "user_state.json"
ARTICLES_FILE = DATA_DIR / "articles.json"
RUNNER = ROOT / "scripts" / "run_fetch.sh"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_news import DEFAULT_MODEL, load_env  # noqa: E402
import distill  # noqa: E402
import notify  # noqa: E402
import sheet_sync  # noqa: E402

# 時間帯（開始時, 終了時）。この範囲で更新時刻を決める
WINDOWS = {
    "morning": {"label": "朝", "range": (4, 11), "default": "07:00"},
    "noon": {"label": "昼", "range": (11, 16), "default": "12:00"},
    "evening": {"label": "夜", "range": (16, 24), "default": "18:30"},
}
LOOKBACK_DAYS = 30
# この時間帯で何日分の閲覧があれば、記録から時刻を決めるか
MIN_DAYS_PER_WINDOW = 3
# 開く時刻のどれくらい前に取得しておくか（取得と要約に数分かかる）
LEAD_MINUTES = 20
# 予定時刻からこれ以上遅れたら、その回は飛ばす（スリープ明けにまとめて走らせない）
MAX_DELAY = timedelta(hours=3)
# 予定時刻の直前に手動で取得していれば、その回は済んだことにする
RECENT_FETCH = timedelta(minutes=40)
EXIT_LOCKED = 3


def now_local() -> datetime:
    return datetime.now().astimezone()


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save_schedule(data: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = SCHEDULE_FILE.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(SCHEDULE_FILE)


def parse_hm(value: str) -> tuple[int, int] | None:
    try:
        h, m = value.split(":")
        h, m = int(h), int(m)
    except (ValueError, AttributeError):
        return None
    return (h, m) if 0 <= h <= 23 and 0 <= m <= 59 else None


def fmt_hm(minutes: int) -> str:
    minutes = max(0, min(minutes, 23 * 60 + 59))
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def in_window(name: str, hm: str) -> bool:
    p = parse_hm(hm)
    if not p:
        return False
    start, end = WINDOWS[name]["range"]
    return start * 60 <= p[0] * 60 + p[1] < end * 60


# ---------------------------------------------------------------- 閲覧時刻の集計


def session_starts() -> list[datetime]:
    state = load_json(STATE_FILE, {})
    cutoff = now_local() - timedelta(days=LOOKBACK_DAYS)
    out = []
    for s in state.get("sessions", []):
        try:
            t = datetime.fromisoformat(str(s.get("start", "")).replace("Z", "+00:00")).astimezone()
        except ValueError:
            continue
        if t >= cutoff:
            out.append(t)
    return sorted(out)


def window_of(t: datetime) -> str | None:
    for name, w in WINDOWS.items():
        start, end = w["range"]
        if start <= t.hour < end:
            return name
    return None


def first_opens(starts: list[datetime]) -> dict[str, list[int]]:
    """時間帯ごとに「その日その時間帯で最初に開いた時刻（分）」を集める"""
    seen: set[tuple[str, str]] = set()
    out: dict[str, list[int]] = {k: [] for k in WINDOWS}
    for t in starts:
        w = window_of(t)
        if not w or (t.date().isoformat(), w) in seen:
            continue
        seen.add((t.date().isoformat(), w))
        out[w].append(t.hour * 60 + t.minute)
    return out


def histogram(starts: list[datetime]) -> dict[str, dict[str, int]]:
    """平日／休日ごとの30分刻みの閲覧開始回数"""
    out: dict[str, Counter] = {"weekday": Counter(), "weekend": Counter()}
    for t in starts:
        bucket = fmt_hm(t.hour * 60 + (t.minute // 30) * 30)
        out["weekend" if t.weekday() >= 5 else "weekday"][bucket] += 1
    return {k: dict(sorted(v.items())) for k, v in out.items()}


# ---------------------------------------------------------------- 計画


def heuristic_plan(firsts: dict[str, list[int]]) -> dict:
    slots = []
    for name, w in WINDOWS.items():
        mins = sorted(firsts[name])
        if len(mins) >= MIN_DAYS_PER_WINDOW:
            # 早い側（下位25%）に合わせ、少し前に取得しておく。10分単位に丸める
            q = mins[max(0, (len(mins) - 1) // 4)]
            t = (q - LEAD_MINUTES) // 10 * 10
            start, end = w["range"]
            t = max(start * 60, min(t, end * 60 - 10))
            slots.append(
                {
                    "name": name,
                    "time": fmt_hm(t),
                    "reason": f"{w['label']}は{fmt_hm(q)}ごろに開くことが多いので、その{LEAD_MINUTES}分前",
                }
            )
        else:
            slots.append({"name": name, "time": w["default"], "reason": "閲覧の記録が少ないため既定の時刻"})
    used = sum(1 for n in WINDOWS if len(firsts[n]) >= MIN_DAYS_PER_WINDOW)
    return {
        "slots": slots,
        "by": "stats" if used else "default",
        "summary": "閲覧の記録から決めました" if used else "記録がたまるまでは既定の時刻で更新します",
    }


def ai_plan(starts: list[datetime], firsts: dict[str, list[int]]) -> dict | None:
    load_env()
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key or len(starts) < 5:
        return None
    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return None

    model = os.environ.get("GEMINI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    days = len({t.date() for t in starts})
    payload = {
        "lookback_days": LOOKBACK_DAYS,
        "days_with_activity": days,
        "sessions": len(starts),
        "histogram_30min": histogram(starts),
        "first_open_per_window": {k: [fmt_hm(m) for m in sorted(v)] for k, v in firsts.items()},
        "windows": {k: f"{w['range'][0]:02d}:00-{w['range'][1] % 24:02d}:00" for k, w in WINDOWS.items()},
    }
    prompt = (
        "あなたはニュースアプリ「Ranbiki」の更新スケジュール担当です。\n"
        "ユーザーがアプリを開いた時刻の記録（ローカル時刻）を見て、ニュースを取得・要約する時刻を"
        "朝(morning)・昼(noon)・夜(evening)の1日3回、それぞれの時間帯(windows)の中で決めてください。\n"
        f"- 取得と要約には数分かかるので、よく開く時刻の{LEAD_MINUTES}分ほど前に終わっているのが理想。\n"
        "- 平日と休日で違う場合は、平日を優先しつつ休日に大きく遅れない時刻にする。\n"
        "- 記録が少ない時間帯は無理に合わせず、朝7:00・昼12:00・夜18:30 を目安にする。\n"
        "- time は HH:MM（10分単位）。reason は日本語で40文字以内。summary は全体の方針を日本語で60文字以内。\n\n"
        + json.dumps(payload, ensure_ascii=False)
    )
    schema = {
        "type": "OBJECT",
        "properties": {
            "slots": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "name": {"type": "STRING", "enum": list(WINDOWS)},
                        "time": {"type": "STRING"},
                        "reason": {"type": "STRING"},
                    },
                    "required": ["name", "time", "reason"],
                },
            },
            "summary": {"type": "STRING"},
        },
        "required": ["slots", "summary"],
    }
    try:
        client = genai.Client(api_key=key)
        res = client.models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.2, response_mime_type="application/json", response_schema=schema
            ),
        )
        data = json.loads(res.text or "")
    except Exception as e:  # noqa: BLE001 - 失敗時は統計で決める
        print(f"[schedule] Gemini での計画に失敗しました: {e}", file=sys.stderr)
        return None

    by_name = {s.get("name"): s for s in data.get("slots", []) if isinstance(s, dict)}
    slots = []
    for name in WINDOWS:
        s = by_name.get(name)
        if not s or not in_window(name, str(s.get("time", ""))):
            print(f"[schedule] Gemini の {name} の時刻が不正なため破棄します: {s}", file=sys.stderr)
            return None
        h, m = parse_hm(s["time"])  # type: ignore[misc]
        slots.append({"name": name, "time": fmt_hm(h * 60 + m), "reason": str(s.get("reason", ""))[:60]})
    return {"slots": slots, "by": "ai", "model": model, "summary": str(data.get("summary", ""))[:80]}


def plan(force: bool = False) -> dict:
    sched = load_json(SCHEDULE_FILE, {})
    today = now_local().date().isoformat()
    if not force and sched.get("planned_on") == today and sched.get("slots"):
        return sched
    starts = session_starts()
    firsts = first_opens(starts)
    result = ai_plan(starts, firsts) or heuristic_plan(firsts)
    sched.update(
        {
            "slots": result["slots"],
            "planned_by": result["by"],
            "model": result.get("model"),
            "summary": result["summary"],
            "planned_on": today,
            "planned_at": now_local().isoformat(timespec="seconds"),
            "sessions_used": len(starts),
        }
    )
    sched.setdefault("runs", {})
    save_schedule(sched)
    times = " / ".join(f"{WINDOWS[s['name']]['label']}{s['time']}" for s in result["slots"])
    print(f"[schedule] 更新時刻を決めました（{result['by']}）: {times}")
    return sched


# ---------------------------------------------------------------- 実行


def last_generated_at() -> datetime | None:
    raw = load_json(ARTICLES_FILE, {}).get("generated_at")
    try:
        return datetime.fromisoformat(str(raw).replace("Z", "+00:00")).astimezone() if raw else None
    except ValueError:
        return None


def article_ids() -> set[str]:
    data = load_json(ARTICLES_FILE, {})
    if not isinstance(data, dict) or data.get("is_dummy"):
        return set()
    return {str(a["id"]) for a in data.get("articles") or [] if isinstance(a, dict) and a.get("id")}


def draw_drop(slot: str) -> None:
    """更新が済んだ回に「蒸留の一滴」を引く（1日1回。引いてあれば何もしない）"""
    try:
        drop = distill.draw(slot)
    except Exception as e:  # noqa: BLE001 抽選の失敗で自動更新を失敗扱いにしない
        print(f"[distill] 抽選できませんでした: {e}", flush=True)
        return
    if drop:
        print("[distill] 今日の一滴を選びました", flush=True)


def slot_time(day: datetime, hm: str) -> datetime:
    h, m = parse_hm(hm) or (0, 0)
    return day.replace(hour=h, minute=m, second=0, microsecond=0)


def tick() -> int:
    sched = plan()
    now = now_local()
    today = now.date().isoformat()
    runs: dict = sched.setdefault("runs", {})
    # 実行履歴は7日分だけ残す
    for day in sorted(runs)[:-7]:
        runs.pop(day, None)
    done_today: dict = runs.setdefault(today, {})

    due = [
        s
        for s in sched["slots"]
        if s["name"] not in done_today and slot_time(now, s["time"]) <= now
    ]
    if not due:
        save_schedule(sched)
        return 0

    # 遅れすぎた回・複数たまった回は、最後の1回だけ実行する
    *older, slot = due
    for s in older:
        done_today[s["name"]] = {
            "at": now.isoformat(timespec="seconds"),
            "result": "skipped",
            "note": "時刻を過ぎていたため次の回とまとめて実行",
        }
    planned = slot_time(now, slot["time"])
    if now - planned > MAX_DELAY:
        # 今日はじめて計画した（導入直後・時刻の見直し直後）なら、止まっていたわけではない
        planned_at = str(sched.get("planned_at", ""))
        fresh = planned_at[:10] == today and planned_at > planned.isoformat(timespec="seconds")
        done_today[slot["name"]] = {
            "at": now.isoformat(timespec="seconds"),
            "result": "skipped",
            "note": "計画した時点で時刻を過ぎていたため見送り"
            if fresh
            else "予定時刻を3時間以上過ぎていたため見送り（Mac mini の停止・スリープなど）",
        }
        save_schedule(sched)
        return 0
    gen = last_generated_at()
    if gen and planned - RECENT_FETCH <= gen:
        done_today[slot["name"]] = {
            "at": now.isoformat(timespec="seconds"),
            "result": "skipped",
            "note": "直前に手動で取得済み",
        }
        save_schedule(sched)
        draw_drop(slot["name"])
        return 0

    print(f"[schedule] {WINDOWS[slot['name']]['label']}の更新（{slot['time']}）を開始します", flush=True)
    started = now_local()
    before = article_ids()
    before_follow = {a["id"] for a in notify.reader_items()}
    # 予定時刻の前に済ませればよいので、半額の Flex 枠で送る（混雑時は fetch_news.py が通常の枠に切り替える）
    code = subprocess.call(["/bin/bash", str(RUNNER), "--flex"], cwd=ROOT)
    new_ids = sorted(article_ids() - before) if code == 0 else []
    # 取得中に別の処理が schedule.json を書き換えている可能性があるので読み直す
    sched = load_json(SCHEDULE_FILE, sched)
    runs = sched.setdefault("runs", {})
    runs.setdefault(today, {})[slot["name"]] = {
        "at": started.isoformat(timespec="seconds"),
        "finished_at": now_local().isoformat(timespec="seconds"),
        "result": "ok" if code == 0 else ("busy" if code == EXIT_LOCKED else "error"),
        "exit_code": code,
        # 今回はじめて出た記事（通知と「今日のまとめ」に使う）
        "new": len(new_ids),
        "new_ids": new_ids[:200],
    }
    if code == EXIT_LOCKED:
        # 手動の取得が走っていた。その回は済んだものとして扱う
        runs[today][slot["name"]]["note"] = "手動の取得と重なったため、そちらを利用"
    save_schedule(sched)
    if code == 0:
        draw_drop(slot["name"])
    try:
        notify.notify_slot(slot["name"], runs[today][slot["name"]]["result"], new_ids)
    except Exception as e:  # noqa: BLE001 通知の失敗で自動更新を失敗扱いにしない
        print(f"[notify] 通知を送れませんでした: {e}", flush=True)
    if code == 0:
        try:
            notify.notify_follow(slot["name"], before_follow)
        except Exception as e:  # noqa: BLE001
            print(f"[notify] フォローの新着の通知を送れませんでした: {e}", flush=True)
    return 0 if code in (0, EXIT_LOCKED) else code


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["tick", "plan", "status"])
    ap.add_argument("--force", action="store_true", help="plan: 今日すでに決めていても決め直す")
    args = ap.parse_args()
    if args.command == "tick":
        code = tick()
        try:
            notify.digest_tick()
        except Exception as e:  # noqa: BLE001
            print(f"[notify] まとめ通知を送れませんでした: {e}", flush=True)
        try:
            load_env()
            sheet_sync.tick()
        except Exception as e:  # noqa: BLE001 同期の失敗で自動更新を失敗扱いにしない
            print(f"[sync] 同期できませんでした: {type(e).__name__}", flush=True)
        return code
    if args.command == "plan":
        plan(force=args.force)
        return 0
    print(json.dumps(load_json(SCHEDULE_FILE, {}), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
