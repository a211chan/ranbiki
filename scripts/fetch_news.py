#!/usr/bin/env python3
"""Ranbiki: RSS取得 → Gemini要約・スコア付け → data/articles.json 書き出し。

使い方:
    python3 scripts/fetch_news.py            # 通常実行（GEMINI_API_KEY 必須）
    python3 scripts/fetch_news.py --no-ai    # AIなし（要約=本文抜粋、スコア=50）
    python3 scripts/fetch_news.py --limit 5  # フィードごとの取得件数
    python3 scripts/fetch_news.py --rescore  # RSSを取りに行かず、行動履歴の補正だけ再計算

GEMINI_API_KEY / GEMINI_MODEL は環境変数、またはリポジトリ直下の .env.local / .env から読む。
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import html
import json
import os
import re
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from behavior import Profile, build_profile, load_exposure, update_exposure
from categories import category_guide, category_ids, fingerprint, load_categories
from feed_stats import update_feed_stats
from safe_fetch import parse_feed

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ["RANBIKI_DATA_DIR"]).resolve() if os.environ.get("RANBIKI_DATA_DIR") else ROOT / "data"
FEEDS_FILE = DATA / "feeds.txt"  # Git管理外。無いときはひな形を使う
FEEDS_SAMPLE_FILE = DATA / "feeds.sample.txt"
PREFS_FILE = DATA / "preferences.md"
PREFS_SAMPLE_FILE = DATA / "preferences.sample.md"
ARTICLES_FILE = DATA / "articles.json"
LOCK_FILE = DATA / ".fetch.lock"
STATE_FILE = DATA / "user_state.json"
EXPOSURE_FILE = DATA / "exposure.json"
WATCH_FILE = DATA / "watchlist.json"
READER_FILE = DATA / "reader.json"
# 購読フィードごとの投稿数・関心度（外部AIが代わりのフィードを探す材料。feed_stats.py）
FEED_STATS_FILE = DATA / "feed_stats.json"
# 候補になった記事すべての要約・採点。フィードに出さなかった記事を毎回要約し直さないためのもの
SUMMARY_CACHE_FILE = DATA / "summaries.json"
SUMMARY_CACHE_DAYS = 7
# フォロー中のサイトの記事はフィード（articles.json）ではなく RSS リーダー画面用の reader.json に貯める
WATCH_FEED_LIMIT = 20  # フォロー中のサイトはフィードごとにこの件数まで取り込む
READER_TTL_DAYS = 30
READER_MAX_ITEMS = 500
EXIT_LOCKED = 3

# カテゴリは data/categories.json（チューニングで嗜好に合わせて変わる）。並び順が優先順位、最後が受け皿
CATEGORY_DEFS = load_categories()
CATEGORIES = category_ids(CATEGORY_DEFS)
CATEGORY_GUIDE = category_guide(CATEGORY_DEFS)
FALLBACK_CATEGORY = CATEGORIES[-1]
DEFAULT_MODEL = "gemini-3.8-flash"
BATCH_SIZE = 10
# Gemini を同時に呼ぶ数と思考量。思考量 low で1バッチ約9秒（既定のままだと約28秒）
GEMINI_CONCURRENCY = int(os.environ.get("RANBIKI_GEMINI_CONCURRENCY", "5"))
GEMINI_THINKING = os.environ.get("RANBIKI_GEMINI_THINKING", "low").strip()
# Flex 枠: 半額だが返答まで数分かかることがある。自動更新（予定時刻の前に済ませる）でだけ使う
FLEX_TIMEOUT_MS = 5 * 60_000  # これを過ぎたら通常の枠で送り直す（予定時刻の20分前に終える計画に収める）
FEED_CONCURRENCY = 8
MAX_ARTICLES = 80
# 鮮度: 関心度に 0.5^(経過時間/半減期) を掛けた rank で並べ、古い記事が上位に張り付かないようにする。
# 経過時間は「公開日時」と「初めて取得した時刻（first_seen）」の古い方から数える（日時が無い・付け直すフィード対策）
FRESH_HALF_LIFE_HOURS = 48
# これより古い記事はフィードに出さない（画面側の src/lib/limits.ts の FEED_HIDE_AFTER_DAYS と同じ値にする）
HIDE_AFTER_DAYS = 7


def load_env() -> None:
    for name in (".env.local", ".env"):
        path = ROOT / name
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def read_feeds() -> list[dict]:
    """購読フィード（feeds.txt）とフォロー中のサイト（watchlist.json）をまとめて返す。"""
    feeds: dict[str, dict] = {}
    feeds_path = FEEDS_FILE if FEEDS_FILE.exists() else FEEDS_SAMPLE_FILE
    if feeds_path.exists():
        for line in feeds_path.read_text(encoding="utf-8").splitlines():
            url = line.strip()
            if url and not url.startswith("#"):
                feeds[url] = {"url": url, "name": None, "watched": False}
    try:
        sites = json.loads(WATCH_FILE.read_text(encoding="utf-8")).get("sites", [])
    except (FileNotFoundError, json.JSONDecodeError):
        sites = []
    for s in sites:
        if s.get("feed"):
            feeds[s["feed"]] = {"url": s["feed"], "name": s.get("name") or None, "watched": True}
    return list(feeds.values())


# 幅のない文字（ゼロ幅スペース・単語結合子・BOM）。絵文字をつなぐ ZWJ (U+200D) は残す
INVISIBLE = re.compile("[\u200b\u2060\ufeff]")


def strip_html(text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", INVISIBLE.sub("", html.unescape(text))).strip()


def entry_time(entry) -> str:
    parsed = entry.get("published_parsed") or entry.get("updated_parsed")
    if parsed:
        return datetime(*parsed[:6], tzinfo=timezone.utc).isoformat()
    return datetime.now(timezone.utc).isoformat()


def fetch_entries(feeds: list[dict], limit: int) -> list[dict]:
    items: dict[str, dict] = {}

    def load(feed: dict):
        print(f"[fetch] {feed['url']}", file=sys.stderr)
        # 内部ネットワーク宛て（リダイレクト先を含む）は取りに行かない
        return parse_feed(feed["url"])

    # 取得は並列、取り込みはフィードの並び順のまま（同じ記事の扱いを毎回同じにする）
    with ThreadPoolExecutor(max_workers=FEED_CONCURRENCY) as pool:
        results = list(pool.map(load, feeds))
    for feed, parsed in zip(feeds, results):
        url = feed["url"]
        if parsed.bozo and not parsed.entries:
            print(f"  ! 取得失敗: {parsed.bozo_exception}", file=sys.stderr)
            continue
        source = feed["name"] or strip_html(parsed.feed.get("title", "")) or url
        for entry in parsed.entries[: max(limit, WATCH_FEED_LIMIT) if feed["watched"] else limit]:
            link = entry.get("link")
            title = strip_html(entry.get("title", ""))
            if not link or not title:
                continue
            aid = hashlib.sha1(link.encode()).hexdigest()[:12]
            body = strip_html(entry.get("summary", "") or entry.get("description", ""))
            if aid in items and items[aid]["watched"]:
                continue  # 同じ記事が複数フィードにある場合はフォロー中のサイト側を優先
            items[aid] = {
                "id": aid,
                "title": title,
                "url": link,
                "source": source,
                "published": entry_time(entry),
                "feed": url,
                "watched": feed["watched"],
                "_body": body[:1500],
            }
    return list(items.values())


HOOK_MAX = 45  # 30〜40字で頼む。少しの超過はそのまま使い、これを超えたら40字に詰める


def clean_hook(value) -> str:
    text = re.sub(r"\s+", " ", value).strip() if isinstance(value, str) else ""
    return text if len(text) <= HOOK_MAX else text[:39] + "…"


# 要約・採点の指示を変えたら上げる（保存済みの採点を作り直す）。
# hook の追加では上げていない: 全件の採点し直しを避け、hook の無い既存記事は画面側で要約から補う
SUMMARY_PROMPT_VERSION = 2


def prefs_hash(prefs: str, model: str) -> str:
    """採点の前提（嗜好プロファイル・モデル・指示・カテゴリ）。変わったら保存済みの採点は使わない"""
    key = f"{prefs.strip()}\n{model}\n{SUMMARY_PROMPT_VERSION}\n{fingerprint(CATEGORY_DEFS)}"
    return hashlib.sha1(key.encode()).hexdigest()[:12]


def load_summary_cache() -> dict:
    try:
        data = json.loads(SUMMARY_CACHE_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data.get("items"), dict) else {"items": {}}
    except (FileNotFoundError, json.JSONDecodeError, AttributeError):
        return {"items": {}}


def load_first_seen() -> dict[str, str]:
    """記事ID → 初めて取得した時刻。前回のフィードの記録と、要約キャッシュの初出時刻から引く"""
    seen = {k: v["at"] for k, v in load_summary_cache()["items"].items() if isinstance(v, dict) and v.get("at")}
    try:
        data = json.loads(ARTICLES_FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        data = {}
    if not data.get("is_dummy"):
        for a in data.get("articles", []):
            if a.get("id") and a.get("first_seen"):
                seen[a["id"]] = a["first_seen"]
    return seen


def load_previous(prefs: str, model: str) -> dict[str, dict]:
    """前回までに要約・採点した記事（ID → 結果）。

    嗜好プロファイル・モデル・指示が変わっていたら関心度を付け直すため、何も再利用しない（その回だけ全件を採点し直す）。
    """
    cache = load_summary_cache()
    if cache.get("prefs_hash") and cache["prefs_hash"] != prefs_hash(prefs, model):
        print("[info] 嗜好プロファイル・モデル・カテゴリ・採点基準のいずれかが変わったため、今回は全件を採点し直します", file=sys.stderr)
        return {}
    previous: dict[str, dict] = dict(cache["items"])
    try:
        data = json.loads(ARTICLES_FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        data = {}
    if not data.get("is_dummy"):
        # AIで要約できた記事だけ再利用する（失敗時の本文抜粋は次回に再要約）
        for a in data.get("articles", []) + load_reader():
            if a.get("ai"):
                previous[a["id"]] = a
    return previous


def save_summary_cache(articles: list[dict], prefs: str, model: str) -> None:
    """AIで要約できた記事を貯め、SUMMARY_CACHE_DAYS より前に初めて見た記事は捨てる。"""
    old = load_summary_cache()
    keep = old["items"] if old.get("prefs_hash") == prefs_hash(prefs, model) else {}
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=SUMMARY_CACHE_DAYS)).isoformat()
    items = {k: v for k, v in keep.items() if v.get("at", "") >= cutoff}
    for a in articles:
        if not a.get("ai"):
            continue
        items[a["id"]] = {
            "category": a["category"],
            "summary": a["summary"],
            **({"hook": a["hook"]} if a.get("hook") else {}),
            "ai_score": a["ai_score"],
            "reason": a.get("reason", ""),
            "ai": True,
            "at": items.get(a["id"], {}).get("at") or now.isoformat(),
        }
    write_atomic({"prefs_hash": prefs_hash(prefs, model), "items": items}, SUMMARY_CACHE_FILE)


def load_reader() -> list[dict]:
    try:
        return json.loads(READER_FILE.read_text(encoding="utf-8")).get("items", [])
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def update_reader(new_items: list[dict], watched_feeds: set[str]) -> list[dict]:
    """フォロー中のサイトの記事を貯める。登録解除したサイトの記事と古い記事は捨てる。"""
    merged = {a["id"]: a for a in load_reader()}
    for a in new_items:
        merged[a["id"]] = a
    cutoff = (datetime.now(timezone.utc) - timedelta(days=READER_TTL_DAYS)).isoformat()
    items = [a for a in merged.values() if a.get("feed") in watched_feeds and a.get("published", "") >= cutoff]
    items.sort(key=lambda a: a.get("published", ""), reverse=True)
    items = items[:READER_MAX_ITEMS]
    write_atomic({"generated_at": datetime.now(timezone.utc).isoformat(), "items": items}, READER_FILE)
    return items


def summarize_with_gemini(
    items: list[dict], prefs: str, behavior_note: str, api_key: str, model: str, flex: bool = False
) -> dict[str, dict]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)
    schema = types.Schema(
        type=types.Type.ARRAY,
        items=types.Schema(
            type=types.Type.OBJECT,
            properties={
                "id": types.Schema(type=types.Type.STRING),
                "category": types.Schema(type=types.Type.STRING, enum=CATEGORIES),
                "summary": types.Schema(type=types.Type.STRING),
                "hook": types.Schema(type=types.Type.STRING),
                "score": types.Schema(type=types.Type.INTEGER),
                "reason": types.Schema(type=types.Type.STRING),
            },
            required=["id", "category", "summary", "hook", "score", "reason"],
        ),
    )
    thinking = types.ThinkingConfig(thinking_level=GEMINI_THINKING) if GEMINI_THINKING else None
    use_thinking = [thinking is not None]  # モデルが対応していなければ外す

    def run(batch: list[dict]) -> list[dict]:
        payload = [
            {"id": it["id"], "title": it["title"], "source": it["source"], "body": it["_body"]}
            for it in batch
        ]
        prompt = (
            "あなたはパーソナルニュースキュレーターです。以下のユーザー嗜好プロファイルを踏まえ、"
            "各記事について次を日本語で出力してください。\n"
            "- summary: 120〜180字の要約（事実ベース、誇張なし）\n"
            "- hook: この記事の注目ポイントを30〜40字の1文で。タイトルの言い換えではなく、"
            "読むと分かる具体的な事実・数字・違いを書く（誇張・煽り・「〜とは？」で終わる問いかけは不可）\n"
            "- category: 次の定義から1つ\n"
            f"{CATEGORY_GUIDE}\n"
            "- score: ユーザーにとっての関心度 0〜100（不要と明記された分野は低く）\n"
            "- reason: スコアの理由を30字以内で\n\n"
            f"## ユーザー嗜好プロファイル\n{prefs}\n\n"
            + (
                "## 実際の閲覧行動（参考。プロファイルと矛盾する場合はプロファイルを優先）\n"
                f"{behavior_note}\n\n"
                if behavior_note
                else ""
            )
            +
            f"## 記事一覧(JSON)\n{json.dumps(payload, ensure_ascii=False)}"
        )
        last: Exception | None = None
        use_flex = flex
        for attempt in range(3):
            try:
                resp = client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=schema,
                        temperature=0.3,
                        thinking_config=thinking if use_thinking[0] else None,
                        service_tier=types.ServiceTier.FLEX if use_flex else None,
                        http_options=types.HttpOptions(timeout=FLEX_TIMEOUT_MS) if use_flex else None,
                    ),
                )
                return json.loads(resp.text or "[]")
            except Exception as e:  # 混雑（429/5xx）や応答の欠けは少し待ってやり直す
                last = e
                if use_flex and getattr(e, "code", None) not in (400, 401, 403, 404):
                    # Flex が混雑・時間切れ・非対応なら、通常の枠で送り直す
                    use_flex = False
                    print(f"  ! Flex 枠で返答が得られなかったため通常の枠で再実行します（{str(e)[:80]}）", file=sys.stderr)
                    continue
                if use_thinking[0] and "thinking" in str(e).lower() and "not supported" in str(e).lower():
                    use_thinking[0] = False
                    print(f"  ! このモデルは思考量 {GEMINI_THINKING} に対応していないため既定で実行します", file=sys.stderr)
                    continue
                if getattr(e, "code", None) in (400, 401, 403, 404):
                    break  # キー・モデル名などの誤りはやり直しても同じ
                if attempt < 2:
                    time.sleep(2 * (attempt + 1))
        raise last  # type: ignore[misc]

    batches = [items[i : i + BATCH_SIZE] for i in range(0, len(items), BATCH_SIZE)]
    results: dict[str, dict] = {}
    done = 0
    lock = threading.Lock()

    def work(batch: list[dict]) -> None:
        nonlocal done
        try:
            rows = run(batch)
        except Exception as e:  # バッチ単位で失敗しても続行
            print(f"  ! Gemini失敗: {e}", file=sys.stderr)
            rows = []
        with lock:
            for r in rows:
                if isinstance(r, dict) and r.get("id"):
                    results[r["id"]] = r
            done += len(batch)
            # 画面の進捗表示は「[gemini] a-b / 合計」の b を完了数として読む
            print(f"[gemini] 1-{done} / {len(items)}", file=sys.stderr)

    with ThreadPoolExecutor(max_workers=max(1, GEMINI_CONCURRENCY)) as pool:
        list(pool.map(work, batches))
    return results


def parse_time(value) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        t = datetime.fromisoformat(value)
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def effective_time(article: dict, now: datetime) -> datetime:
    """鮮度の基準時刻。公開日時と初めて取得した時刻の古い方（未来の日時は現在に丸める）"""
    times = [t for t in (parse_time(article.get("published")), parse_time(article.get("first_seen"))) if t]
    return min([*times, now])


def freshness(article: dict, now: datetime) -> float:
    age_hours = (now - effective_time(article, now)).total_seconds() / 3600
    return 0.5 ** (age_hours / FRESH_HALF_LIFE_HOURS)


def is_stale(article: dict, now: datetime) -> bool:
    return now - effective_time(article, now) > timedelta(days=HIDE_AFTER_DAYS)


def apply_scores(articles: list[dict], profile: Profile, now: datetime | None = None) -> list[dict]:
    """ai_score に行動補正を足して score（関心度）を決め、鮮度を掛けた rank の順に並べる。"""
    now = now or datetime.now(timezone.utc)
    for a in articles:
        base = int(a.get("ai_score", a.get("score", 50)))
        a["ai_score"] = base
        a["score"], a["boost"], a["boost_reason"] = profile.apply(a, base)
        a["rank"] = round(a["score"] * freshness(a, now), 2)
    articles.sort(key=lambda a: (a["rank"], effective_time(a, now)), reverse=True)
    if profile.active:
        boosted = sum(1 for a in articles if a["boost"])
        print(f"[behavior] 行動 {profile.event_count} 件・見送り {profile.skip_count} 件から {boosted} 件のスコアを補正", file=sys.stderr)
    else:
        print(f"[behavior] 行動が {profile.event_count} 件のため補正なし（5件から有効）", file=sys.stderr)
    return articles


def rescore_only() -> int:
    try:
        data = json.loads(ARTICLES_FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        print(f"{ARTICLES_FILE} を読み込めません。", file=sys.stderr)
        return 1
    profile = build_profile(STATE_FILE, load_exposure(EXPOSURE_FILE))
    now = datetime.now(timezone.utc)
    articles = apply_scores(data.get("articles", []), profile, now)
    data["articles"] = articles if data.get("is_dummy") else [a for a in articles if not is_stale(a, now)]
    write_atomic(data)
    print(f"[done] {len(data['articles'])} 件を再採点しました（{len(articles) - len(data['articles'])} 件は古いため外しました）。", file=sys.stderr)
    return 0


def write_atomic(data: dict, path: Path = ARTICLES_FILE) -> None:
    DATA.mkdir(exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=DATA, suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-ai", action="store_true", help="Geminiを使わずに書き出す")
    ap.add_argument("--limit", type=int, default=30, help="フィードごとの取得件数")
    ap.add_argument("--rescore", action="store_true", help="行動履歴による補正だけ再計算する")
    ap.add_argument("--flex", action="store_true", help="Gemini の Flex 枠（半額・返答に数分かかる）で送る。自動更新用")
    args = ap.parse_args()

    # launchd の定期実行とアプリからの手動実行が重ならないようにする
    DATA.mkdir(exist_ok=True)
    lock = open(LOCK_FILE, "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("別の取得処理が実行中です。終わるまでお待ちください。", file=sys.stderr)
        return EXIT_LOCKED

    if args.rescore:
        return rescore_only()

    load_env()
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    model = os.environ.get("GEMINI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    if not api_key and not args.no_ai:
        print("GEMINI_API_KEY が未設定です。AIなしで実行する場合は --no-ai を付けてください。", file=sys.stderr)
        return 1

    feeds = read_feeds()
    if not feeds:
        print(f"{FEEDS_FILE} と {WATCH_FILE} にフィードがありません。", file=sys.stderr)
        return 1

    items = fetch_entries(feeds, args.limit)
    if not items:
        print("記事を取得できませんでした。既存の articles.json は変更しません。", file=sys.stderr)
        return 1

    prefs_path = PREFS_FILE if PREFS_FILE.exists() else PREFS_SAMPLE_FILE
    prefs = prefs_path.read_text(encoding="utf-8") if prefs_path.exists() else ""
    previous = load_previous(prefs, model)
    first_seen = load_first_seen()
    now_iso = datetime.now(timezone.utc).isoformat()
    profile = build_profile(STATE_FILE, load_exposure(EXPOSURE_FILE))

    if args.no_ai:
        ai = {}
    else:
        todo = [it for it in items if it["id"] not in previous]
        print(f"[info] 新規 {len(todo)} 件 / 既存要約の再利用 {len(items) - len(todo)} 件", file=sys.stderr)
        if todo and args.flex:
            print("[info] Flex 枠（半額）で送ります。返答に数分かかることがあります", file=sys.stderr)
        ai = summarize_with_gemini(todo, prefs, profile.prompt_note(), api_key, model, args.flex) if todo else {}
        if todo and not ai:
            print(
                "Gemini API の呼び出しがすべて失敗しました。APIキーとモデル名を確認してください。",
                file=sys.stderr,
            )
            return 1

    articles = []
    for it in items:
        r = ai.get(it["id"]) or previous.get(it["id"]) or {}
        category = r.get("category") if r.get("category") in CATEGORIES else FALLBACK_CATEGORY
        articles.append(
            {
                "id": it["id"],
                "title": it["title"],
                "url": it["url"],
                "source": it["source"],
                "published": it["published"],
                "first_seen": first_seen.get(it["id"], now_iso),
                "category": category,
                "summary": r.get("summary") or it["_body"][:180],
                **({"hook": hook} if (hook := clean_hook(r.get("hook"))) else {}),
                # 既存記事は前回の ai_score（行動補正前）を使う
                "ai_score": max(0, min(100, int(r.get("ai_score", r.get("score", 50))))),
                "reason": r.get("reason", ""),
                "ai": bool(r),
                "feed": it["feed"],
                "watched": it["watched"],
            }
        )

    if not args.no_ai:
        save_summary_cache(articles, prefs, model)
    now = datetime.now(timezone.utc)
    articles = apply_scores(articles, profile, now)
    # フォロー中のサイトの記事はリーダー画面へ、それ以外はフィードへ（鮮度込みの順に上限まで。古すぎる記事は外す）
    watched = [a for a in articles if a["watched"]]
    fresh = [a for a in articles if not a["watched"] and not is_stale(a, now)]
    stale = sum(1 for a in articles if not a["watched"]) - len(fresh)
    if stale:
        print(f"[fresh] {HIDE_AFTER_DAYS}日より前の記事 {stale} 件をフィードから外しました", file=sys.stderr)
    kept = fresh[:MAX_ARTICLES]
    write_atomic(
        {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "is_dummy": False,
            "articles": kept,
        }
    )
    reader = update_reader(watched, {f["url"] for f in feeds if f["watched"]})
    update_feed_stats(
        FEED_STATS_FILE,
        STATE_FILE,
        [a for a in articles if not a["watched"]],
        {a["id"] for a in kept},
        [f for f in feeds if not f["watched"]],
        effective_time,
        now,
    )
    update_exposure(EXPOSURE_FILE, kept + watched)
    print(
        f"[done] {len(kept)} 件をフィードに、フォロー中のサイト {len(watched)} 件をフォロー画面に書き出しました"
        f"（リーダー計 {len(reader)} 件）。",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
