"""取得バッチまわり（蒸留の一滴・hook・スプレッドシート同期）の単体テスト。外部へは接続しない。

    .venv/bin/python -m unittest discover -s tests
"""
import json
import os
import random
import sys
import tempfile
import threading
import unittest
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

os.environ.setdefault("RANBIKI_DATA_DIR", tempfile.mkdtemp())  # 本物の data/ には触れない
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import distill  # noqa: E402
import fetch_news  # noqa: E402
import notify  # noqa: E402
import safe_fetch  # noqa: E402
import schedule  # noqa: E402
import sheet_sync  # noqa: E402

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 26, 22, 0, tzinfo=JST)
URL = "https://script.google.com/macros/s/x/exec"
TOKEN = "t" * 32


def article(aid, score=90, category="ai", **extra):
    return {"id": aid, "title": f"記事{aid}", "url": f"https://example.com/{aid}", "source": "S",
            "category": category, "summary": "要約", "score": score, **extra}


class TempData(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        for module in (distill, sheet_sync):
            for name in dir(module):
                value = getattr(module, name)
                if name.endswith("_FILE") and isinstance(value, Path) and "sample" not in value.name:
                    self.patch(module, name, self.dir / value.name)
        self.patch(sheet_sync, "DATA_DIR", self.dir)

    def patch(self, target, name, value):
        p = mock.patch.object(target, name, value)
        p.start()
        self.addCleanup(p.stop)

    def put(self, name, data):
        (self.dir / name).write_text(json.dumps(data), encoding="utf-8")

    def get(self, name):
        return json.loads((self.dir / name).read_text(encoding="utf-8"))


class DistillTest(TempData):
    def test_draws_once_a_day(self):
        self.put("articles.json", {"articles": [article("a"), article("b")]})
        first = distill.draw("morning", NOW, random.Random(1))
        self.assertEqual((first["date"], first["slot"], first["dismissed"]), ("2026-12-26", "morning", False))
        self.assertIsNone(distill.draw("noon", NOW))
        self.assertEqual(self.get("distill_state.json")["articleId"], first["article"]["id"])

    def test_next_day_avoids_previous_and_keeps_history(self):
        self.put("articles.json", {"articles": [article("a"), article("b")]})
        first = distill.draw("morning", NOW)["article"]["id"]
        second = distill.draw("morning", NOW + timedelta(days=1))["article"]["id"]
        self.assertNotEqual(first, second)
        self.assertEqual([h["articleId"] for h in self.get("distill_state.json")["history"]], [first])

    def test_skips_touched_and_low_interest(self):
        self.put("articles.json", {"articles": [article(x) for x in "abc"] + [article("low", 50), article("no", 20)]})
        self.put("user_state.json", {"read": {"a": "t"}, "saved": [article("b")], "later": [article("c")]})
        self.assertEqual(distill.draw("morning", NOW)["article"]["id"], "low")

    def test_no_candidate_or_broken_state(self):
        self.put("articles.json", {"articles": [article("no", 20)]})
        self.assertIsNone(distill.draw("morning", NOW))
        self.put("articles.json", {"is_dummy": True, "articles": [article("a")]})
        self.assertIsNone(distill.draw("morning", NOW))
        (self.dir / "distill_state.json").write_text("{", encoding="utf-8")
        self.put("articles.json", {"articles": [article("a")]})
        self.assertIsNotNone(distill.draw("morning", NOW))

    def test_is_random(self):
        self.put("articles.json", {"articles": [article(str(i)) for i in range(10)]})
        picked = set()
        for seed in range(20):
            (self.dir / "distill_state.json").unlink(missing_ok=True)
            picked.add(distill.draw("morning", NOW, random.Random(seed))["article"]["id"])
        self.assertGreater(len(picked), 1)


class HookTest(unittest.TestCase):
    def test_clean_hook(self):
        self.assertEqual(fetch_news.clean_hook(" 注目 \n点 "), "注目 点")
        self.assertEqual(len(fetch_news.clean_hook("あ" * 45)), 45)
        self.assertEqual(len(fetch_news.clean_hook("あ" * 46)), 40)
        self.assertEqual(fetch_news.clean_hook(None), "")

    def test_cache_keeps_hook_and_old_items(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(fetch_news, "DATA", Path(d)), mock.patch.object(
            fetch_news, "SUMMARY_CACHE_FILE", Path(d) / "summaries.json"
        ), mock.patch.object(fetch_news, "ARTICLES_FILE", Path(d) / "articles.json"), mock.patch.object(
            fetch_news, "READER_FILE", Path(d) / "reader.json"
        ):
            fetch_news.save_summary_cache(
                [article("new", ai=True, ai_score=90, hook="注目"), article("old", ai=True, ai_score=80)], "p", "m"
            )
            items = fetch_news.load_previous("p", "m")
        self.assertEqual(items["new"]["hook"], "注目")
        self.assertNotIn("hook", items["old"])  # 既存記事はそのまま再利用し、採点し直さない


class FakeSheet:
    """受け側（Code.gs）の応答を真似る"""

    def __init__(self):
        self.calls = []

    def __call__(self, url, payload):
        self.calls.append(payload)
        return {"ok": True, "groups": [
            {"sheet_id": i + 1, "tab": g["tab"], "ids": [r["id"] for r in g["rows"]]}
            for i, g in enumerate(payload["groups"])
        ]}

    @property
    def ids(self):
        return [r["id"] for c in self.calls for g in c["groups"] for r in g["rows"]]


class SyncTest(TempData):
    def setUp(self):
        super().setUp()
        p = mock.patch.dict(os.environ, {"RANBIKI_SHEET_SYNC_URL": URL, "RANBIKI_SHEET_SYNC_TOKEN": TOKEN})
        p.start()
        self.addCleanup(p.stop)
        self.sheet = FakeSheet()

    def test_selects_saved_or_85_and_sends_only_new(self):
        self.put("articles.json", {"articles": [article("a", 85), article("b", 84)]})
        self.put("reader.json", {"items": [article("r", 90)]})
        self.put("user_state.json", {"saved": [article("s", 30), article("a", 85)]})
        self.assertEqual(sheet_sync.run(NOW, self.sheet)["sent"], 3)
        self.assertEqual(sorted(self.sheet.ids), ["a", "r", "s"])
        kinds = {r["id"]: r["kind"] for c in self.sheet.calls for g in c["groups"] for r in g["rows"]}
        self.assertEqual(kinds, {"a": "保存", "s": "保存", "r": "高関心"})
        archived = [json.loads(x) for x in (self.dir / "sync_archive.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual(sorted(x["id"] for x in archived), ["a", "r", "s"])
        self.put("articles.json", {"articles": [article("a", 85), article("n", 99)]})
        self.assertEqual(sheet_sync.run(NOW + timedelta(days=1), self.sheet)["sent"], 1)
        self.assertEqual(self.sheet.ids[-1], "n")

    def test_failure_is_recorded_and_retried(self):
        self.put("articles.json", {"articles": [article("a")]})

        def down(url, payload):
            raise sheet_sync.SyncError("ウェブアプリに接続できませんでした")

        self.assertEqual(sheet_sync.tick(NOW, down)["result"], "error")
        self.assertEqual(self.get("sync_state.json")["synced"], {})
        self.assertIsNone(sheet_sync.tick(NOW + timedelta(minutes=15), self.sheet))
        self.assertEqual(sheet_sync.tick(NOW + timedelta(minutes=30), self.sheet)["sent"], 1)
        self.assertIsNone(sheet_sync.tick(NOW + timedelta(minutes=90), self.sheet))

    def test_gives_up_after_max_attempts(self):
        self.put("articles.json", {"articles": [article("a")]})
        bad = lambda url, payload: {"ok": False, "error": "unauthorized"}  # noqa: E731
        for i in range(sheet_sync.MAX_ATTEMPTS):
            self.assertIn("トークン", sheet_sync.tick(NOW + timedelta(minutes=30 * i), bad)["message"])
        self.assertIsNone(sheet_sync.tick(NOW + timedelta(minutes=119), bad))

    def test_notebook_failure_keeps_articles_and_is_retried_without_new_ones(self):
        self.put("articles.json", {"articles": [article("a")]})
        result = sheet_sync.run(NOW, lambda url, payload: {**self.sheet(url, payload), "notebook": "failed"})
        self.assertEqual((result["result"], result["sent"]), ("error", 1))
        self.assertIn("NotebookLM", result["message"])
        ok = lambda url, payload: {**self.sheet(url, payload), "notebook": "ok"}  # noqa: E731
        retry = sheet_sync.tick(NOW + timedelta(minutes=30), ok)
        self.assertEqual((retry["result"], retry["sent"]), ("ok", 0))
        self.assertEqual(self.sheet.calls[-1]["groups"], [])
        calls = len(self.sheet.calls)
        sheet_sync.run(NOW + timedelta(days=1), ok)
        self.assertEqual(len(self.sheet.calls), calls)

    def test_partial_failure_keeps_accepted(self):
        self.put("articles.json", {"articles": [article("a"), article("d", category="dev")]})

        def half(url, payload):
            reply = self.sheet(url, payload)
            reply["groups"][1] = {"error": "unknown_book"}
            return reply

        result = sheet_sync.run(NOW, half)
        self.assertEqual((result["result"], result["sent"]), ("error", 1))
        self.assertEqual(len(self.get("sync_state.json")["synced"]), 1)

    def test_label_change_keeps_tab_and_alias_merges(self):
        self.put("articles.json", {"articles": [article("a")]})
        sheet_sync.run(NOW, self.sheet)
        saved = self.get("notebook_map.json")
        self.assertEqual(saved["categories"]["ai"]["resolved"], {"book": "main", "sheet_id": 1})
        saved["aliases"] = {"genai": "ai"}
        self.put("notebook_map.json", saved)
        self.put("articles.json", {"articles": [article("b"), article("c", category="genai")]})
        with mock.patch.object(sheet_sync, "load_categories", return_value=[{"id": "ai", "label": "人工知能"}, {"id": "genai", "label": "生成AI"}]):
            sheet_sync.run(NOW + timedelta(days=1), self.sheet)
        groups = self.sheet.calls[-1]["groups"]
        self.assertEqual([(g["tab"], g["sheet_id"], len(g["rows"])) for g in groups], [("AI", 1, 2)])

    def test_moving_to_another_book_forgets_sheet_id(self):
        entry = {"book": "media", "tab": "AI", "resolved": {"book": "main", "sheet_id": 1}}
        self.assertNotIn("sheet_id", sheet_sync.group_payload(entry, []))

    def test_broken_map_is_not_overwritten(self):
        self.put("articles.json", {"articles": [article("a")]})
        (self.dir / "notebook_map.json").write_text("{編集中", encoding="utf-8")
        self.assertEqual(sheet_sync.run(NOW, self.sheet)["result"], "error")
        self.assertEqual((self.dir / "notebook_map.json").read_text(encoding="utf-8"), "{編集中")
        self.assertEqual(self.sheet.calls, [])

    def test_before_time_or_unconfigured_does_nothing(self):
        self.assertIsNone(sheet_sync.tick(NOW - timedelta(minutes=1), self.sheet))
        with mock.patch.dict(os.environ, {"RANBIKI_SHEET_SYNC_URL": "", "RANBIKI_SHEET_SYNC_TOKEN": ""}):
            self.assertIsNone(sheet_sync.tick(NOW, self.sheet))
        self.assertFalse((self.dir / "sync_state.json").exists())

    def test_token_is_only_sent_to_google_and_never_recorded(self):
        self.put("articles.json", {"articles": [article("a")]})
        with mock.patch.dict(os.environ, {"RANBIKI_SHEET_SYNC_URL": "https://evil.example/exec"}):
            self.assertEqual(sheet_sync.run(NOW, self.sheet)["result"], "error")
        self.assertEqual(self.sheet.calls, [])

        def boom(url, payload):
            raise RuntimeError(payload["token"])

        sheet_sync.run(NOW, boom)
        self.assertNotIn(TOKEN, (self.dir / "sync_state.json").read_text(encoding="utf-8"))
        redirects = sheet_sync._Redirects()
        with self.assertRaises(sheet_sync.SyncError):
            redirects.redirect_request(mock.Mock(), None, 302, "", {}, "https://evil.example/")

    def test_large_backlog_is_chunked(self):
        self.put("user_state.json", {"saved": [article(str(i)) for i in range(120)]})
        self.assertEqual(sheet_sync.run(NOW, self.sheet)["sent"], 120)
        self.assertEqual(len(self.sheet.calls), 3)


class PostTest(unittest.TestCase):
    """GAS と同じく、POST に 302 を返して応答を別のURLで渡すサーバーを相手にする"""

    def serve(self, body, location="/echo"):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                seen.append(("POST", self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(302)
                self.send_header("Location", location)
                self.end_headers()

            def do_GET(self):
                seen.append(("GET", self.headers.get("Content-Length")))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_port}/exec", seen

    def post(self, url):
        follow = urllib.request.HTTPRedirectHandler.redirect_request  # 移動先の制限だけ外す（別のテストで確認）
        with mock.patch.object(sheet_sync._Redirects, "redirect_request", follow):
            return sheet_sync.post(url, {"token": TOKEN})

    def test_follows_redirect_without_resending_body(self):
        url, seen = self.serve(b'{"ok": true}')
        self.assertEqual(self.post(url), {"ok": True})
        self.assertEqual([m for m, _ in seen], ["POST", "GET"])
        self.assertIsNone(seen[1][1])

    def test_login_page_is_an_error(self):
        url, _ = self.serve(b"<html>Sign in</html>")
        with self.assertRaisesRegex(sheet_sync.SyncError, "公開範囲"):
            self.post(url)

    def test_other_redirects_are_refused(self):
        url, seen = self.serve(b"{}", "https://evil.example/")
        with self.assertRaises(sheet_sync.SyncError):
            sheet_sync.post(url, {"token": TOKEN})
        self.assertEqual(len(seen), 1)


class FeedTest(unittest.TestCase):
    def serve(self, body):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "text/xml")  # charset なし（LISTEN と同じ）
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_port}/rss"

    def test_oversized_feed_is_cut_without_garbling(self):
        items = "".join(
            f"<item><title>日刊{i}</title><link>https://example.com/{i}</link>"
            f"<description>最新の情報をまとめました</description></item>"
            for i in range(5)
        )
        body = f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>番組</title>{items}</channel></rss>'.encode()
        url = self.serve(body)
        start = body.index("最新".encode(), body.index("日刊3".encode()))
        with mock.patch.dict(os.environ, {"RANBIKI_ALLOW_PRIVATE_FEEDS": "1"}):
            for cut in range(start, start + 6):  # 4件目の説明文の、文字の境目と途中のどちらで切れても
                with self.subTest(cut=cut), mock.patch.object(safe_fetch, "MAX_BYTES", cut):
                    parsed = safe_fetch.parse_feed(url)
                    self.assertEqual([e.title for e in parsed.entries], ["日刊0", "日刊1", "日刊2"])
                    self.assertEqual(parsed.feed.title, "番組")

    def test_invisible_characters_are_removed(self):
        self.assertEqual(fetch_news.strip_html("\u2060\u2060◆<b>日刊</b>\u200b&#8288; →A\ufeff"), "◆ 日刊 →A")
        self.assertEqual(fetch_news.strip_html("👩\u200d💻"), "👩\u200d💻")


class FollowNotifyTest(TempData):
    def setUp(self):
        super().setUp()
        for name in ("SUBS_FILE", "READER_FILE", "WATCH_FILE"):
            self.patch(notify, name, self.dir / getattr(notify, name).name)
        self.send = mock.Mock(return_value={"on": "ok"})
        self.patch(notify, "send", self.send)
        self.put("push_subscriptions.json", {"subscriptions": [
            {"id": "on", "endpoint": "https://p/1", "keys": {"auth": "a"}, "prefs": {"follow": True}},
            {"id": "old", "endpoint": "https://p/2", "keys": {"auth": "a"}, "prefs": {"morning": True}},
        ]})
        self.put("watchlist.json", {"sites": [
            {"feed": "A", "added_at": "2026-12-20T00:00:00.000Z"},
            {"feed": "B", "added_at": "2026-12-20T00:00:00.000Z"},
            {"feed": "muted", "added_at": "2026-12-20T00:00:00.000Z", "notify": False},
        ]})

    def item(self, aid, feed, published="2026-12-26T00:00:00+00:00"):
        return article(aid, feed=feed, source=f"サイト{feed}", published=published)

    def run_with(self, *items, before=()):
        self.put("reader.json", {"items": list(items)})
        notify.notify_follow("noon", set(before))

    def test_only_new_items_from_unmuted_sites_go_to_opted_in_devices(self):
        self.run_with(self.item("1", "A"), self.item("2", "A"), self.item("3", "muted"), before={"1"})
        subs, payload, _ = self.send.call_args.args
        self.assertEqual([s["id"] for s in subs], ["on"])
        self.assertEqual((payload["title"], payload["body"], payload["url"]), ("サイトAに新着1件", "記事2", "/#follow"))

    def test_nothing_is_sent_without_news(self):
        self.run_with(
            self.item("1", "A"),
            self.item("2", "muted"),
            self.item("3", "unfollowed"),
            self.item("4", "B", "2026-12-19T23:59:59+00:00"),  # フォローする前の記事
            before={"1"},
        )
        self.send.assert_not_called()

    def test_each_site_is_shown_before_repeating_one(self):
        self.run_with(
            self.item("1", "A", "2026-12-26T03:00:00+00:00"),
            self.item("2", "A", "2026-12-26T02:00:00+00:00"),
            self.item("3", "B", "2026-12-26T01:00:00+00:00"),
        )
        payload = self.send.call_args.args[1]
        self.assertEqual(payload["title"], "フォロー中の2サイトに新着3件")
        self.assertEqual(payload["body"], "サイトA: 記事1\nサイトB: 記事3")

    def test_tick_compares_with_the_items_before_the_fetch(self):
        self.patch(schedule, "SCHEDULE_FILE", self.dir / "schedule.json")
        self.patch(schedule, "ARTICLES_FILE", self.dir / "articles.json")
        self.patch(schedule, "now_local", lambda: NOW)
        self.patch(schedule, "plan", lambda: {"slots": [{"name": "evening", "time": "21:50"}]})
        self.patch(schedule, "draw_drop", mock.Mock())
        self.put("reader.json", {"items": [self.item("1", "A")]})

        def fetch(*_a, **_k):
            self.put("reader.json", {"items": [self.item("1", "A"), self.item("2", "B")]})
            return 0

        with mock.patch.object(schedule.subprocess, "call", fetch):
            self.assertEqual(schedule.tick(), 0)
        self.assertEqual(self.send.call_args.args[1]["title"], "サイトBに新着1件")


class ScheduleTest(unittest.TestCase):
    def test_sync_and_draw_failures_do_not_break_the_tick(self):
        boom = mock.Mock(side_effect=RuntimeError("x"))
        with mock.patch.object(schedule, "tick", return_value=0), mock.patch.object(
            schedule.notify, "digest_tick"
        ), mock.patch.object(schedule, "load_env"), mock.patch.object(
            schedule.sheet_sync, "tick", boom
        ), mock.patch.object(schedule.distill, "draw", boom), mock.patch.object(sys, "argv", ["schedule.py", "tick"]):
            schedule.draw_drop("morning")
            self.assertEqual(schedule.main(), 0)
        self.assertEqual(boom.call_count, 2)


if __name__ == "__main__":
    unittest.main()
