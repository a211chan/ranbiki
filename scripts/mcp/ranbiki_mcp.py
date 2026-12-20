#!/usr/bin/env python3
"""Ranbiki の MCP サーバー（stdio）。Hermes Agent などの外部AIに「提案だけ」できる道具を渡す。

外部ライブラリは使わない（標準ライブラリのみ）。Ranbiki のエージェントAPI（/api/agent/*）を
トークン付きで呼ぶだけで、データのファイルには触らない。提案は保留に入り、反映はアプリで本人が承認したときだけ。

環境変数:
  RANBIKI_AGENT_TOKEN  .env.local の RANBIKI_AGENT_TOKENS に書いた、このエージェントのトークン（必須）
  RANBIKI_URL          Ranbiki のサーバー（既定: http://127.0.0.1:3000）
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

SERVER_INFO = {"name": "ranbiki", "version": "1.0.0"}
SUPPORTED_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
BASE_URL = os.environ.get("RANBIKI_URL", "http://127.0.0.1:3000").rstrip("/")
TOKEN = os.environ.get("RANBIKI_AGENT_TOKEN", "").strip()
TIMEOUT = 30

TOOLS = [
    {
        "name": "get_profile_context",
        "description": (
            "Ranbiki の嗜好プロファイル（ニュースの関心度を採点するAIへの指示）と、"
            "カテゴリ、直近14日に本人が開いた・保存した記事のタイトルを返す。改善案を考える前に読む。読み取りのみ。"
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "propose_profile",
        "description": (
            "嗜好プロファイルの改善案（全文・日本語・1000文字以内）を提出する。"
            "すぐには反映されず、本人がアプリで差分を見て承認したときだけ置き換わる。"
            "同じエージェントの前の案がまだ保留中なら、この案で置き換わる。"
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "改善したプロファイルの全文", "maxLength": 1000},
                "reason": {"type": "string", "description": "何をなぜ変えたか（200文字まで）", "maxLength": 200},
            },
            "required": ["text", "reason"],
            "additionalProperties": False,
        },
    },
    {
        "name": "list_feeds",
        "description": "購読中のフィードとフォロー中のサイト（URLと名前）を返す。重ならない提案をするために使う。読み取りのみ。",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "get_feed_stats",
        "description": (
            "購読中のフィードごとの直近30日の投稿数（posts）・最後の投稿（last_post）・AIの平均関心度（avg_ai_score）・"
            "フィードに出た／開いた／保存した数・関心度（interest）を返す。candidates は関心度が高いのに投稿が少ないフィードのURL。"
            "代わり・追加のフィードを探す前に読む。読み取りのみ。"
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "propose_feed",
        "description": (
            "購読フィード（RSS/Atom）を提案する。サイトURLでもフィードURLでもよい。"
            "Ranbiki がフィードを確かめてから保留に入れ、本人がアプリで承認したときだけ追加される。1時間に10件まで。"
            "投稿が少ないフィードをきっかけに探したときは related_feed（そのフィードのURL）と kind を付ける。"
            "見送られた・期限切れになった提案と同じフィードは90日間受け付けない。"
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "サイトかフィードのURL（https://〜）"},
                "name": {"type": "string", "description": "サイト名（60文字まで）", "maxLength": 60},
                "reason": {"type": "string", "description": "勧める理由（200文字まで）", "maxLength": 200},
                "related_feed": {
                    "type": "string",
                    "description": "きっかけになった購読中のフィードのURL（get_feed_stats の url）。任意",
                },
                "kind": {
                    "type": "string",
                    "enum": ["alternative", "additional"],
                    "description": "alternative: 同じ分野で更新の多い代わり / additional: 補う追加。related_feed を付けるときは必須",
                },
            },
            "required": ["url", "name", "reason"],
            "additionalProperties": False,
        },
    },
    {
        "name": "list_proposals",
        "description": "このエージェントが出した提案（フィード・プロファイル改善案）と、その状態（pending/accepted/rejected/expired）。",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
]

# 道具 → (メソッド, パス, 本文に入れるキー)
ROUTES = {
    "get_profile_context": ("GET", "/api/agent/preferences", ()),
    "propose_profile": ("POST", "/api/agent/preferences", ("text", "reason")),
    "list_feeds": ("GET", "/api/agent/feeds", ()),
    "get_feed_stats": ("GET", "/api/agent/feed-stats", ()),
    "propose_feed": ("POST", "/api/agent/proposals", ("url", "name", "reason", "related_feed", "kind")),
    "list_proposals": ("GET", "/api/agent/proposals", ()),
}


def log(msg: str) -> None:
    print(f"[ranbiki-mcp] {msg}", file=sys.stderr, flush=True)


def call_api(method: str, path: str, body: dict | None) -> tuple[bool, str]:
    if not TOKEN:
        return False, "RANBIKI_AGENT_TOKEN が設定されていません"
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(
        BASE_URL + path,
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
            return True, res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:500]
        if e.code == 404:
            detail = "エージェントAPIが無効です（Ranbiki 側の RANBIKI_AGENT_TOKENS が未設定）"
        elif e.code == 401:
            detail = "トークンが違います"
        return False, f"HTTP {e.code}: {detail}"
    except (urllib.error.URLError, TimeoutError) as e:
        return False, f"Ranbiki に接続できませんでした（{BASE_URL}）: {e}"


def call_tool(name: str, args: dict) -> dict:
    if name not in ROUTES:
        raise KeyError(name)
    method, path, keys = ROUTES[name]
    body = {k: args.get(k) for k in keys} if method == "POST" else None
    ok, text = call_api(method, path, body)
    return {"content": [{"type": "text", "text": text}], "isError": not ok}


def handle(msg: dict) -> dict | None:
    method = msg.get("method")
    mid = msg.get("id")
    if mid is None:  # 通知（notifications/initialized など）には返事をしない
        return None
    params = msg.get("params") or {}
    if method == "initialize":
        requested = params.get("protocolVersion")
        version = requested if requested in SUPPORTED_VERSIONS else SUPPORTED_VERSIONS[0]
        result = {
            "protocolVersion": version,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": SERVER_INFO,
            "instructions": (
                "Ranbiki（個人用ニュースアプリ）への提案用。プロファイル改善は get_profile_context で読んでから "
                "propose_profile で全文を出す。提案は本人がアプリで承認するまで反映されない。"
            ),
        }
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        name = params.get("name", "")
        try:
            result = call_tool(name, params.get("arguments") or {})
        except KeyError:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": f"Unknown tool: {name}"}}
    else:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Method not found: {method}"}}
    return {"jsonrpc": "2.0", "id": mid, "result": result}


def main() -> None:
    if not TOKEN:
        log("RANBIKI_AGENT_TOKEN が未設定です（道具は呼べますが、すべてエラーになります）")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            try:
                reply = handle(msg) if isinstance(msg, dict) else None
            except Exception as e:  # 想定外の失敗でもサーバーは落とさない
                log(f"error: {e!r}")
                reply = {"jsonrpc": "2.0", "id": msg.get("id"), "error": {"code": -32603, "message": "Internal error"}}
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
