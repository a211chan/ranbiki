"""フィード取得の入口。内部ネットワーク宛て（ループバック・プライベート・リンクローカル・Tailscale 等）を拒否する。

feedparser に URL を直接渡すと、リダイレクトの先が内部アドレスでもそのまま取りに行く。
ここでは取得を urllib で行い、最初の URL とリダイレクトの各段で宛先のアドレスを確かめてから、
取れた本文を feedparser に渡す（アプリ側 src/lib/feedDiscovery.ts と同じ考え方）。

自宅の RSSHub など、内部のフィードをわざと購読しているときは RANBIKI_ALLOW_PRIVATE_FEEDS=1 で確認を外せる。
"""

from __future__ import annotations

import ipaddress
import os
import socket
import urllib.error
import urllib.parse
import urllib.request

import feedparser

TIMEOUT = 20
MAX_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 5
USER_AGENT = "Ranbiki/1.0 (personal RSS reader; feedparser)"
_CGNAT = ipaddress.ip_network("100.64.0.0/10")  # Tailscale もここ


class BlockedURL(Exception):
    pass


def allow_private() -> bool:
    return os.environ.get("RANBIKI_ALLOW_PRIVATE_FEEDS", "").strip() in ("1", "true", "yes")


def is_private_ip(text: str) -> bool:
    ip = ipaddress.ip_address(text.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or (isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT)
    )


def check_url(url: str) -> None:
    """http(s) で、名前解決した宛先がすべて外部のアドレスかを確かめる。だめなら BlockedURL"""
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise BlockedURL(f"http(s) 以外のURL: {url}")
    if allow_private():
        return
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
    except socket.gaierror as e:
        raise BlockedURL(f"{parts.hostname} が見つかりません") from e
    addrs = {info[4][0] for info in infos}
    if not addrs or any(is_private_ip(a) for a in addrs):
        raise BlockedURL(f"内部ネットワーク宛てのため取得しません: {parts.hostname}")


class _CheckedRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = MAX_REDIRECTS

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_CheckedRedirect)


def trim_partial(body: bytes) -> bytes:
    """上限で打ち切った本文を、最後まで届いた記事の終わりで切りそろえる。

    文字の途中で切れたまま渡すと UTF-8 として読めず、feedparser が別の文字コードとみなして全体が文字化けする。
    """
    for mark in (b"</item>", b"</entry>", b">"):
        end = body.rfind(mark)
        if end >= 0:
            return body[: end + len(mark)]
    return body


def parse_feed(url: str):
    """URL を安全に取得して feedparser の結果を返す。取得できないときも feedparser と同じ形（bozo=1）で返す"""
    try:
        check_url(url)
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
        with _opener.open(req, timeout=TIMEOUT) as res:
            body = res.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                body = trim_partial(body[:MAX_BYTES])
            headers = {k.lower(): v for k, v in res.headers.items()}
            headers["content-location"] = res.geturl()
        return feedparser.parse(body, response_headers=headers)
    except (BlockedURL, urllib.error.URLError, OSError, ValueError) as e:
        result = feedparser.FeedParserDict(entries=[], feed=feedparser.FeedParserDict(), bozo=1, bozo_exception=e)
        return result
