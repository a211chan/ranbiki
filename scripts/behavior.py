"""行動履歴（開いた・元記事を読んだ・保存した・見送った）から記事スコアの補正値を計算する。

考え方:
  カテゴリ／配信元ごとに「実際に画面に映った記事数」に対する「反応の重み付き合計」の割合を出し、
  全体平均と比べてよく反応する対象は加点、あまり反応しない対象は減点する。
  表示数が少ない対象は全体平均に寄せて（ベイズ平滑化）、たまたまの1回で大きく振れないようにする。

  未読の扱い:
    見逃し（画面に映っていない）… 計算に入れない
    保留（忙しい閲覧で映っただけ）… 分母には入るが反応は 0
    見送り（落ち着いた閲覧で2回以上映って開かなかった）… 弱いマイナス（SKIP_WEIGHT）
    ※ フォロー中のサイトの記事は見送っても減点しない。後で開いた記事は見送りを取り消して通常の反応として数える。

入力:
  data/user_state.json の events / impressions / read（アプリが記録）
  data/exposure.json（このモジュールが記録。どの記事を何カテゴリとして配信したか）
"""
from __future__ import annotations

import json
import math
import os
import tempfile
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from categories import category_labels, load_categories

# later=あとで読むに入れた（興味はあるが今は読めない）
WEIGHTS = {"open": 1.0, "later": 1.0, "click": 2.0, "save": 3.0}
SKIP_WEIGHT = 0.5  # 見送り1件あたりの減点（開いた=+1 より小さく）
SKIP_AFTER_CALM_VIEWS = 2  # src/lib/attention.ts と揃える
TTL_DAYS = 90
MIN_EVENTS = 5  # これ未満の行動しかない間は補正しない（コールドスタート）
PRIOR = 5.0  # 平滑化の強さ（表示数がこの程度になるまで全体平均寄り）
CATEGORY_SCALE, CATEGORY_MAX = 8.0, 15
SOURCE_SCALE, SOURCE_MAX = 5.0, 8
TOTAL_MAX = 20

# 表示名は data/categories.json から（チューニングで変わる）
CATEGORY_LABELS = category_labels(load_categories())


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(ts: str) -> datetime | None:
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (ValueError, AttributeError):
        return None


def _read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _write_json(path: Path, data) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def load_exposure(path: Path) -> dict[str, dict]:
    return _read_json(path, {})


def update_exposure(path: Path, articles: list[dict]) -> dict[str, dict]:
    """配信した記事を記録し、保持期間を過ぎたものを捨てる。"""
    exposure: dict[str, dict] = _read_json(path, {})
    now = _now()
    for a in articles:
        if a["id"] not in exposure:
            exposure[a["id"]] = {
                "category": a["category"],
                "source": a["source"],
                "watched": bool(a.get("watched")),
                "seen_at": now.isoformat(),
            }
        else:
            # カテゴリは再要約で変わることがあるので最新に合わせる
            exposure[a["id"]]["category"] = a["category"]
            exposure[a["id"]]["watched"] = bool(a.get("watched"))
    cutoff = now - timedelta(days=TTL_DAYS)
    exposure = {k: v for k, v in exposure.items() if (_parse(v.get("seen_at", "")) or now) >= cutoff}
    _write_json(path, exposure)
    return exposure


def _boost(eng: float, exp: int, overall: float, scale: float, cap: int) -> int:
    # 見送りで eng がマイナスになり得るので、比率は下限を設けてから対数を取る
    rate = max((eng + PRIOR * overall) / (exp + PRIOR), overall / 8)
    return max(-cap, min(cap, round(scale * math.log2(rate / overall))))


@dataclass
class Profile:
    category: dict[str, int] = field(default_factory=dict)
    source: dict[str, int] = field(default_factory=dict)
    recent_titles: list[str] = field(default_factory=list)
    skipped_titles: list[str] = field(default_factory=list)
    event_count: int = 0
    skip_count: int = 0

    @property
    def active(self) -> bool:
        return self.event_count >= MIN_EVENTS

    def apply(self, article: dict, base: int) -> tuple[int, int, str]:
        """(最終スコア, 補正値, 補正理由) を返す。"""
        if not self.active:
            return base, 0, ""
        c = self.category.get(article["category"], 0)
        s = self.source.get(article["source"], 0)
        boost = max(-TOTAL_MAX, min(TOTAL_MAX, c + s))
        parts = []
        if c:
            label = CATEGORY_LABELS.get(article["category"], article["category"])
            parts.append(f"{'よく読む' if c > 0 else 'あまり読まない'}「{label}」{c:+d}")
        if s:
            parts.append(f"{'よく読む' if s > 0 else 'あまり読まない'}「{article['source']}」{s:+d}")
        return max(0, min(100, base + boost)), boost, " / ".join(parts)

    def prompt_note(self) -> str:
        """Gemini に渡す行動傾向のメモ（プロファイル本文とは別の参考情報）。"""
        if not self.active:
            return ""
        lines = []
        liked = [CATEGORY_LABELS.get(k, k) for k, v in sorted(self.category.items(), key=lambda x: -x[1]) if v > 0]
        disliked = [CATEGORY_LABELS.get(k, k) for k, v in sorted(self.category.items(), key=lambda x: x[1]) if v < 0]
        if liked:
            lines.append(f"- 実際によく開くカテゴリ: {', '.join(liked[:4])}")
        if disliked:
            lines.append(f"- 表示されてもあまり開かないカテゴリ: {', '.join(disliked[:4])}")
        if self.recent_titles:
            lines.append("- 最近保存した／元記事まで読んだ記事:")
            lines.extend(f"  - {t}" for t in self.recent_titles)
        if self.skipped_titles:
            lines.append("- 落ち着いて見ているときに、タイトルを見て開かなかった記事（弱い参考）:")
            lines.extend(f"  - {t}" for t in self.skipped_titles)
        return "\n".join(lines)


def _is_skipped(imp: dict) -> bool:
    return bool(imp.get("resurfaced")) or int(imp.get("calm", 0)) >= SKIP_AFTER_CALM_VIEWS


def build_profile(state_path: Path, exposure: dict[str, dict]) -> Profile:
    state = _read_json(state_path, {})
    cutoff = _now() - timedelta(days=TTL_DAYS)
    impressions: dict[str, dict] = {
        k: v
        for k, v in (state.get("impressions") or {}).items()
        if (_parse(v.get("last", "")) or cutoff) > cutoff
    }
    read = set((state.get("read") or {}).keys())

    # 分母にする「表示実績」: 画面に映った記録があればそれを使い、無い時期の分は配信実績で代用する
    if impressions:
        base: dict[str, dict] = {k: {"category": v["category"], "source": v["source"]} for k, v in impressions.items()}
    else:
        base = {k: {"category": v["category"], "source": v["source"]} for k, v in exposure.items()}

    events = [
        e
        for e in state.get("events", [])
        if e.get("type") in WEIGHTS
        and (e.get("id") in base or e.get("id") in exposure)
        and (_parse(e.get("at", "")) or cutoff) > cutoff
    ]
    for e in events:
        # 画面記録を始める前に開いた記事なども分母に含める（カテゴリは配信時の値を優先）
        if e["id"] not in base:
            src = exposure.get(e["id"], e)
            base[e["id"]] = {"category": src.get("category"), "source": src.get("source")}

    engaged = {e["id"] for e in events}
    skipped = [
        (k, v)
        for k, v in impressions.items()
        if _is_skipped(v)
        and k not in read
        and k not in engaged
        and not exposure.get(k, {}).get("watched")  # フォロー中のサイトは減点しない
    ]

    profile = Profile(event_count=len(events), skip_count=len(skipped))
    if not profile.active or not base:
        return profile

    for key, scale, cap, target in (
        ("category", CATEGORY_SCALE, CATEGORY_MAX, profile.category),
        ("source", SOURCE_SCALE, SOURCE_MAX, profile.source),
    ):
        exp: dict[str, int] = {}
        for v in base.values():
            exp[v[key]] = exp.get(v[key], 0) + 1
        pos: dict[str, float] = {}
        for e in events:
            k = base[e["id"]][key]
            pos[k] = pos.get(k, 0.0) + WEIGHTS[e["type"]]
        overall = sum(pos.values()) / max(1, sum(exp.values()))
        if overall <= 0:
            continue
        eng = dict(pos)
        for k_id, v in skipped:
            k = base.get(k_id, v)[key]
            eng[k] = eng.get(k, 0.0) - SKIP_WEIGHT
        for k, n in exp.items():
            b = _boost(eng.get(k, 0.0), n, overall, scale, cap)
            if b:
                target[k] = b

    strong = [e for e in events if e["type"] in ("click", "save")]
    strong.sort(key=lambda e: e.get("at", ""), reverse=True)
    seen: set[str] = set()
    for e in strong:
        if e["id"] not in seen and e.get("title"):
            seen.add(e["id"])
            profile.recent_titles.append(e["title"])
        if len(profile.recent_titles) >= 8:
            break

    skipped.sort(key=lambda kv: kv[1].get("last", ""), reverse=True)
    profile.skipped_titles = [v["title"] for _, v in skipped[:8] if v.get("title")]
    return profile
