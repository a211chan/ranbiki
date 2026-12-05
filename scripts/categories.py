"""フィードのカテゴリ定義（data/categories.json、無ければ data/categories.sample.json）。

並び順がそのまま優先順位とタブの並びになり、最後のカテゴリはどれにも当てはまらない記事の受け皿になる。
チューニング（アプリ）が嗜好に合わせて書き換える。
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ["RANBIKI_DATA_DIR"]).resolve() if os.environ.get("RANBIKI_DATA_DIR") else ROOT / "data"
CATEGORIES_FILE = DATA / "categories.json"
CATEGORIES_SAMPLE_FILE = ROOT / "data" / "categories.sample.json"


def load_categories() -> list[dict]:
    for path in (CATEGORIES_FILE, CATEGORIES_SAMPLE_FILE):
        try:
            cats = json.loads(path.read_text(encoding="utf-8")).get("categories", [])
        except (FileNotFoundError, json.JSONDecodeError, AttributeError):
            continue
        cats = [c for c in cats if isinstance(c, dict) and c.get("id") and c.get("label")]
        if cats:
            return cats
    return [{"id": "tech", "label": "テック", "guide": "すべての記事"}]


def category_ids(cats: list[dict]) -> list[str]:
    return [c["id"] for c in cats]


def category_labels(cats: list[dict]) -> dict[str, str]:
    return {c["id"]: c["label"] for c in cats}


def category_guide(cats: list[dict]) -> str:
    lines = [f"- {c['id']}（{c['label']}）: {c.get('guide', '')}" for c in cats]
    lines.append(
        "主題で1つ選ぶ。複数にまたがるときは、この並びで先にあるものを優先する。"
        f"どれにも当てはまらなければ {cats[-1]['id']}。"
    )
    return "\n".join(lines)


def fingerprint(cats: list[dict]) -> str:
    """採点のやり直しが必要かを判定するための文字列（id・定義が変われば変わる）"""
    return json.dumps([[c["id"], c.get("guide", "")] for c in cats], ensure_ascii=False)
