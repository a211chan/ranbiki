"""購読フィードごとの投稿数と関心度の集計（data/feed_stats.json）。

取得のたびに、各フィードで見つかった記事（ID・基準時刻・AIの関心度）を STATS_DAYS 日分ためておき、
フィードごとに「直近の投稿数・最後の投稿・平均関心度・フィードに出た数・開いた／保存した数」を出す。
「関心度は高いのに投稿が少ない」フィードを見つけ、外部AI（Hermes Agent など）が代わり・追加のフィードを探す材料にする。
fetch_news.py から使う。
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

STATS_DAYS = 30
# 「投稿が少ない」: STATS_DAYS 日でこの件数以下
LOW_POSTS = 4
# 「関心度が高い」: interest がこれ以上
HIGH_INTEREST = 70
# 開いた・保存した割合による関心度の上乗せ（割合 50% で最大）
ENGAGEMENT_BONUS = 20
ENGAGEMENT_CAP = 0.5


def _load(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) and isinstance(data.get("feeds"), dict) else {"feeds": {}}
    except (FileNotFoundError, json.JSONDecodeError):
        return {"feeds": {}}


def _engaged(state_path: Path) -> tuple[set[str], set[str]]:
    """user_state.json の行動ログから、開いた（open/click）記事と保存した記事の ID"""
    try:
        state = json.loads(state_path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return set(), set()
    opened, saved = set(), set()
    for e in state.get("events", []) if isinstance(state, dict) else []:
        if not isinstance(e, dict) or not e.get("id"):
            continue
        if e.get("type") in ("open", "click"):
            opened.add(e["id"])
        elif e.get("type") == "save":
            saved.add(e["id"])
    return opened, saved


def update_feed_stats(
    path: Path,
    state_path: Path,
    articles: list[dict],
    shown_ids: set[str],
    feeds: list[dict],
    effective_time,
    now: datetime,
) -> dict:
    """今回の取得結果を足して集計し直し、path に書く。書いた内容を返す。

    articles: 今回取得した全記事（feed・ai・ai_score・published・first_seen を持つ）
    shown_ids: 今回フィードに出した記事の ID
    effective_time: fetch_news.effective_time（公開日時と初出の古い方）
    """
    data = _load(path)
    cutoff = now - timedelta(days=STATS_DAYS)
    subscribed = {f["url"]: f for f in feeds}
    out: dict[str, dict] = {}
    for url, rec in data["feeds"].items():
        if url in subscribed and isinstance(rec, dict):
            out[url] = {"since": rec.get("since") or now.isoformat(), "items": dict(rec.get("items") or {})}
    for url in subscribed:
        out.setdefault(url, {"since": now.isoformat(), "items": {}})

    for a in articles:
        rec = out.get(a.get("feed", ""))
        if rec is None:
            continue
        old = rec["items"].get(a["id"], {})
        item = {"t": effective_time(a, now).isoformat(), "shown": bool(old.get("shown")) or a["id"] in shown_ids}
        if a.get("ai"):
            item["s"] = int(a.get("ai_score", 50))
        elif "s" in old:
            item["s"] = old["s"]
        rec["items"][a["id"]] = item

    opened, saved = _engaged(state_path)
    for url, rec in out.items():
        rec["items"] = {k: v for k, v in rec["items"].items() if v.get("t", "") >= cutoff.isoformat()}
        items = rec["items"]
        scores = [v["s"] for v in items.values() if "s" in v]
        shown = [k for k, v in items.items() if v.get("shown")]
        n_open = sum(1 for k in items if k in opened)
        n_save = sum(1 for k in items if k in saved)
        avg = round(sum(scores) / len(scores)) if scores else None
        rate = (len({k for k in shown if k in opened or k in saved}) / len(shown)) if shown else 0.0
        interest = (
            min(100, round(avg + ENGAGEMENT_BONUS * min(rate, ENGAGEMENT_CAP) / ENGAGEMENT_CAP)) if avg is not None else None
        )
        posts = len(items)
        rec["summary"] = {
            "posts": posts,
            "last_post": max((v["t"] for v in items.values()), default=None),
            "avg_ai_score": avg,
            "shown": len(shown),
            "opened": n_open,
            "saved": n_save,
            "engagement_rate": round(rate, 2),
            "interest": interest,
            # 関心度が高いのに投稿が少ない → 代わり・追加のフィードを探す候補
            "low_posts_high_interest": interest is not None and interest >= HIGH_INTEREST and posts <= LOW_POSTS,
        }

    result = {
        "generated_at": now.isoformat(),
        "window_days": STATS_DAYS,
        "thresholds": {"low_posts": LOW_POSTS, "high_interest": HIGH_INTEREST},
        "feeds": out,
    }
    path.parent.mkdir(exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    tmp.replace(path)
    return result
