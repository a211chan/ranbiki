import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * 外部AI（エージェント）用APIのトークン。
 * `.env.local` の RANBIKI_AGENT_TOKENS に `名前=トークン` をカンマ区切りで書く（例: hermes=…）。
 * 未設定なら /api/agent/* は無効（404）。公開リポジトリをそのまま動かしても口は開かない
 */
const MIN_TOKEN_LENGTH = 32;
const NAME = /^[a-z0-9_-]{1,32}$/i;

interface AgentToken {
  name: string;
  digest: Buffer;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest();

let warned = false;
function tokens(): AgentToken[] {
  const raw = process.env.RANBIKI_AGENT_TOKENS ?? "";
  const out: AgentToken[] = [];
  for (const part of raw.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const token = part.slice(i + 1).trim();
    if (!NAME.test(name) || token.length < MIN_TOKEN_LENGTH) {
      if (!warned && part.trim()) console.warn(`[agent] RANBIKI_AGENT_TOKENS の「${name}」は無効です（名前は英数字、トークンは${MIN_TOKEN_LENGTH}文字以上）`);
      continue;
    }
    out.push({ name, digest: sha256(token) });
  }
  warned = true;
  return out;
}

export type AgentAuth = { ok: true; agent: string } | { ok: false; response: Response };

/** Authorization: Bearer <token> を照合する。長さで差が出ないよう、ハッシュ同士を timingSafeEqual で比べる */
export function authenticateAgent(req: Request): AgentAuth {
  const list = tokens();
  if (list.length === 0) {
    return { ok: false, response: Response.json({ error: "not found" }, { status: 404 }) };
  }
  const header = req.headers.get("authorization") ?? "";
  const m = header.match(/^Bearer\s+(\S+)$/i);
  if (m) {
    const digest = sha256(m[1]);
    // 一致しても途中で抜けない（どのトークンと一致したかを時間で漏らさない）
    let agent: string | null = null;
    for (const t of list) if (timingSafeEqual(t.digest, digest)) agent ??= t.name;
    if (agent) return { ok: true, agent };
  }
  return {
    ok: false,
    response: Response.json(
      { error: "unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="ranbiki-agent"' } },
    ),
  };
}

/** 本文は小さいJSONだけ受け付ける */
export async function readSmallJson(req: Request, maxBytes = 4096): Promise<unknown> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw new RangeError("too large");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new RangeError("too large");
  return JSON.parse(text);
}
