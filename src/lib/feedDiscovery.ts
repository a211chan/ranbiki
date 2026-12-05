import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const COMMON_PATHS = ["/feed", "/rss", "/feed.xml", "/rss.xml", "/atom.xml", "/index.xml", "/index.rdf"];

export class DiscoveryError extends Error {}

/** 内部ネットワーク宛て（ループバック・プライベート・リンクローカル・Tailscale等）か */
function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

/** サーバーから外部へ取りに行くので、内部ネットワークへのアクセスは拒否する */
async function assertPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new DiscoveryError("http(s) のURLを指定してください");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw new DiscoveryError(`${url.hostname} が見つかりません`);
  if (addrs.some(isPrivateAddress)) throw new DiscoveryError("内部ネットワークのURLは登録できません");
}

/** リダイレクトを1段ずつ検査しながら取得し、本文（上限 MAX_BYTES）と最終URLを返す */
async function safeFetch(input: URL): Promise<{ url: URL; contentType: string; body: string }> {
  let url = input;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublicUrl(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Ranbiki/1.0 (personal RSS reader)", Accept: "*/*" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok) throw new DiscoveryError(`${url.hostname} から ${res.status} が返されました`);

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    const body = new TextDecoder().decode(Buffer.concat(chunks));
    return { url, contentType: res.headers.get("content-type") ?? "", body };
  }
  throw new DiscoveryError("リダイレクトが多すぎます");
}

function looksLikeFeed(contentType: string, body: string): boolean {
  if (/(rss|atom)\+xml/i.test(contentType)) return true;
  const head = body.slice(0, 2000);
  return /<rss[\s>]|<feed[\s>]|<rdf:RDF[\s>]/i.test(head);
}

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractTitle(body: string): string {
  const m = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").slice(0, 80) : "";
}

/** HTML の <link rel="alternate" type="application/rss+xml|atom+xml" href> を拾う */
function findAlternateLinks(html: string, base: URL): URL[] {
  const out: URL[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (name: string) =>
      tag.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find(Boolean);
    if (!/alternate/i.test(attr("rel") ?? "")) continue;
    if (!/(rss|atom)\+xml/i.test(attr("type") ?? "")) continue;
    const href = attr("href");
    if (!href) continue;
    try {
      out.push(new URL(decodeEntities(href), base));
    } catch {
      /* 壊れたURLは無視 */
    }
  }
  return out;
}

export interface DiscoveredFeed {
  feed: string;
  /** サイト（フィード）のタイトル。表示名の初期値に使う */
  title: string;
  /** 入力されたサイトのURL（フィードを直接指定された場合はフィードURL） */
  site: string;
}

/** サイトのURL（またはフィードURL）から購読できるフィードを見つける */
export async function discoverFeed(raw: string): Promise<DiscoveredFeed> {
  let input: URL;
  try {
    input = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new DiscoveryError("URLの形式が正しくありません");
  }

  const page = await safeFetch(input);
  if (looksLikeFeed(page.contentType, page.body)) {
    return { feed: page.url.href, title: extractTitle(page.body), site: input.href };
  }

  const siteTitle = extractTitle(page.body);
  const candidates = [
    ...findAlternateLinks(page.body, page.url),
    ...COMMON_PATHS.map((p) => new URL(p, page.url.origin)),
  ];
  const tried = new Set<string>();
  for (const candidate of candidates) {
    if (tried.has(candidate.href)) continue;
    tried.add(candidate.href);
    try {
      const res = await safeFetch(candidate);
      if (looksLikeFeed(res.contentType, res.body)) {
        return { feed: res.url.href, title: extractTitle(res.body) || siteTitle, site: input.href };
      }
    } catch {
      /* 次の候補へ */
    }
  }
  throw new DiscoveryError("このサイトのRSS/Atomフィードが見つかりませんでした。フィードのURLを直接入力してみてください");
}
