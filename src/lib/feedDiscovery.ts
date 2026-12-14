import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const COMMON_PATHS = ["/feed", "/rss", "/feed.xml", "/rss.xml", "/atom.xml", "/index.xml", "/index.rdf"];

/** 見つからなかった理由（チューニングの提案で、カードを出さなかった理由を伝えるのに使う） */
export type DiscoveryErrorKind = "invalid" | "private" | "dns" | "refused" | "http" | "timeout" | "network" | "no_feed";

export class DiscoveryError extends Error {
  constructor(
    message: string,
    readonly kind: DiscoveryErrorKind = "no_feed",
  ) {
    super(message);
  }
}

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
    throw new DiscoveryError("http(s) のURLを指定してください", "invalid");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw new DiscoveryError(`${url.hostname} が見つかりません`, "dns");
  if (addrs.some(isPrivateAddress)) throw new DiscoveryError("内部ネットワークのURLは登録できません", "private");
}

/** 1回の取得の待ち時間。deadline（確認全体の締め切り）があれば早いほうで打ち切る */
function requestSignal(deadline?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return deadline ? AbortSignal.any([timeout, deadline]) : timeout;
}

/** リダイレクトを1段ずつ検査しながら取得し、本文（上限 MAX_BYTES）と最終URLを返す */
async function safeFetch(input: URL, deadline?: AbortSignal): Promise<{ url: URL; contentType: string; body: string }> {
  let url = input;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublicUrl(url);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: requestSignal(deadline),
        headers: { "User-Agent": "Ranbiki/1.0 (personal RSS reader)", Accept: "*/*" },
      });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw timeout
        ? new DiscoveryError(`${url.hostname} が時間内に応答しませんでした`, "timeout")
        : new DiscoveryError(`${url.hostname} に接続できませんでした`, "network");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok) {
      const refused = res.status === 401 || res.status === 403 || res.status === 429;
      throw new DiscoveryError(`${url.hostname} から ${res.status} が返されました`, refused ? "refused" : "http");
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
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
    } catch {
      throw new DiscoveryError(`${url.hostname} が時間内に応答しませんでした`, "timeout");
    }
    const body = new TextDecoder().decode(Buffer.concat(chunks));
    return { url, contentType: res.headers.get("content-type") ?? "", body };
  }
  throw new DiscoveryError("リダイレクトが多すぎます", "http");
}

function looksLikeFeed(contentType: string, body: string): boolean {
  if (/(rss|atom)\+xml/i.test(contentType)) return true;
  // XML宣言・スタイルシート指定・長いコメントの後ろに本体が来るフィードもあるので、少し広めに見る
  const head = body.slice(0, 10_000);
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

/** フィードの最新記事のタイトル（先頭から n 件）。提案を承認するときの判断材料に使う */
function extractItemTitles(body: string, n = 3): string[] {
  const out: string[] = [];
  for (const block of body.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? []) {
    const t = extractTitle(block);
    if (t) out.push(t);
    if (out.length >= n) break;
  }
  return out;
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
  /** 最新記事のタイトル（最大3件） */
  latest: string[];
}

/** 候補を並列に試し、フィードだったもののうち並び順で最初のものを返す */
async function firstFeed(candidates: URL[], deadline?: AbortSignal): Promise<{ url: URL; body: string } | null> {
  const results = await Promise.allSettled(candidates.map((c) => safeFetch(c, deadline)));
  for (const r of results) {
    if (r.status === "fulfilled" && looksLikeFeed(r.value.contentType, r.value.body)) return r.value;
  }
  return null;
}

/**
 * サイトのURL（またはフィードURL）から購読できるフィードを見つける。
 * budgetMs を渡すと、確認全体をその時間で打ち切る（チューニングの提案の確認で、返答を待たせすぎないため）
 */
export async function discoverFeed(raw: string, opts: { budgetMs?: number } = {}): Promise<DiscoveredFeed> {
  let input: URL;
  try {
    input = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new DiscoveryError("URLの形式が正しくありません", "invalid");
  }
  const deadline = opts.budgetMs ? AbortSignal.timeout(opts.budgetMs) : undefined;

  const page = await safeFetch(input, deadline);
  if (looksLikeFeed(page.contentType, page.body)) {
    return { feed: page.url.href, title: extractTitle(page.body), site: input.href, latest: extractItemTitles(page.body) };
  }

  const siteTitle = extractTitle(page.body);
  // ページが案内しているフィード（alternate）を先に、無ければよくあるパスをまとめて試す
  const seen = new Set<string>();
  const unique = (urls: URL[]) =>
    urls.filter((u) => {
      if (seen.has(u.href)) return false;
      seen.add(u.href);
      return true;
    });
  const waves = [
    unique(findAlternateLinks(page.body, page.url)).slice(0, 4),
    unique(COMMON_PATHS.map((p) => new URL(p, page.url.origin))),
  ];
  for (const wave of waves) {
    if (!wave.length) continue;
    const found = await firstFeed(wave, deadline);
    if (found) {
      return {
        feed: found.url.href,
        title: extractTitle(found.body) || siteTitle,
        site: input.href,
        latest: extractItemTitles(found.body),
      };
    }
  }
  if (deadline?.aborted) {
    throw new DiscoveryError(`${input.hostname} のフィードを時間内に確認できませんでした`, "timeout");
  }
  throw new DiscoveryError(
    "このサイトのRSS/Atomフィードが見つかりませんでした。フィードのURLを直接入力してみてください",
    "no_feed",
  );
}
