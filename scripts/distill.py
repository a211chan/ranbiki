#!/usr/bin/env python3
"""
蒸留の一滴。1日1回、フィードの記事から1本だけランダムに選び、アプリを開いたときに見せる。

    python3 scripts/distill.py draw          # 今日の分がまだ無ければ抽選する（通常は schedule.py が呼ぶ）
    python3 scripts/distill.py draw --force  # 今日の分を引き直す（表示の確認用。articles.json が無ければダミー記事から引く）
    python3 scripts/distill.py status        # いまの状態を表示する

朝・昼・夜の自動更新が終わるたびに呼ばれ、その日の最初の1回だけ抽選する（2回目以降は何もしない）。
状態は data/distill_state.json（Git管理外）に置く。書き手は2つ:
  - このスクリプト … 今日の一滴（date・slot・articleId・記事の控え article）と、これまでの記録（history）
  - アプリ（src/lib/distill.ts） … 閉じたときに dismissed を true にするだけ
どちらも一時ファイル経由で置き換えるので、読み手が書きかけを見ることはない。
"""
from __future__ import annotations

import json
import os
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RANBIKI_DATA_DIR") or ROOT / "data")
STATE_FILE = DATA_DIR / "distill_state.json"
ARTICLES_FILE = DATA_DIR / "articles.json"
SAMPLE_ARTICLES_FILE = ROOT / "data" / "articles.sample.json"
USER_STATE_FILE = DATA_DIR / "user_state.json"

# 関心度がこの値以上の記事から引く。1本も無ければ次の値まで広げ、それでも無ければその日は出さない
MIN_SCORES = (65, 40)
HISTORY_DAYS = 30
# 記事に含める項目（画面で詳細を開くのに要るもの）
ARTICLE_KEYS = (
    "id", "title", "url", "source", "published", "first_seen", "category", "summary", "hook",
    "score", "ai_score", "boost", "boost_reason", "reason", "feed", "watched",
)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def load_state(path: Path) -> dict:
    data = load_json(path, {})
    return data if isinstance(data, dict) else {}


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def score_of(article: dict) -> float:
    value = article.get("score")
    return value if isinstance(value, (int, float)) else 0


def candidates(articles: list[dict], user_state: dict, used: set[str]) -> list[dict]:
    """まだ触れていない記事（開いた・保存した・あとで読むに入れた・以前の一滴、を除く）を関心度で絞る"""
    touched = set(used) | set(user_state.get("read") or {})
    for key in ("saved", "later"):
        touched |= {a.get("id") for a in user_state.get(key) or [] if isinstance(a, dict)}
    fresh = [a for a in articles if a.get("id") and a.get("title") and a.get("url") and a["id"] not in touched]
    for floor in MIN_SCORES:
        pool = [a for a in fresh if score_of(a) >= floor]
        if pool:
            return pool
    return []


def draw(slot: str, now: datetime | None = None, rng: random.Random | None = None, force: bool = False) -> dict | None:
    """今日の一滴を引いて保存する。すでに引いてある・候補が無いときは None"""
    now = now or datetime.now().astimezone()
    today = now.date().isoformat()
    state = load_state(STATE_FILE)
    if state.get("date") == today and not force:
        return None

    history = [h for h in state.get("history") or [] if isinstance(h, dict)]
    if state.get("articleId"):
        history.append({k: state.get(k) for k in ("date", "articleId", "dismissed")})
    cutoff = (now - timedelta(days=HISTORY_DAYS)).date().isoformat()
    history = [h for h in history if str(h.get("date") or "") >= cutoff]

    source = ARTICLES_FILE if ARTICLES_FILE.exists() or not force else SAMPLE_ARTICLES_FILE
    data = load_json(source, {})
    if not isinstance(data, dict) or (data.get("is_dummy") and not force):
        return None
    articles = [a for a in data.get("articles") or [] if isinstance(a, dict)]
    pool = candidates(articles, load_state(USER_STATE_FILE), {str(h.get("articleId")) for h in history})
    if not pool:
        return None
    chosen = (rng or random.SystemRandom()).choice(pool)
    drop = {
        "date": today,
        "slot": slot,
        "articleId": chosen["id"],
        "dismissed": False,
        "drawn_at": now.isoformat(timespec="seconds"),
        "article": {k: chosen[k] for k in ARTICLE_KEYS if k in chosen},
    }
    write_json(STATE_FILE, {"version": 1, **drop, "history": history})
    return drop


def main() -> int:
    args = sys.argv[1:]
    if args[:1] == ["status"]:
        print(json.dumps(load_state(STATE_FILE), ensure_ascii=False, indent=2))
        return 0
    if args[:1] == ["draw"]:
        drop = draw("manual", force="--force" in args)
        print(f"[distill] 今日の一滴: {drop['article']['title']}" if drop else "[distill] 抽選しませんでした（抽選済み、または候補なし）")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
