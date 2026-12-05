import { connection } from "next/server";
import type { Article, UserStateAction } from "@/lib/types";
import { applyUserAction, getUserState } from "@/lib/userState";

export async function GET() {
  await connection();
  return Response.json(await getUserState(), { headers: { "Cache-Control": "no-store" } });
}

const isIdList = (v: unknown, max = 500): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length <= 200);

function parseSession(v: unknown): Extract<UserStateAction, { action: "session" }>["session"] | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  if (typeof s.id !== "string" || !/^[\w-]{8,64}$/.test(s.id)) return null;
  if (typeof s.start !== "string" || Number.isNaN(Date.parse(s.start))) return null;
  if (typeof s.durationMs !== "number" || !Number.isFinite(s.durationMs) || s.durationMs < 0) return null;
  if (!isIdList(s.seen) || !isIdList(s.opened) || !isIdList(s.resurfaced)) return null;
  return {
    id: s.id,
    start: new Date(s.start).toISOString(),
    durationMs: Math.min(s.durationMs, 24 * 3_600_000),
    seen: s.seen,
    opened: s.opened,
    resurfaced: s.resurfaced,
    skim: s.skim === true,
  };
}

function parse(body: unknown): UserStateAction | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const id = typeof b.id === "string" && b.id.length <= 200 ? b.id : null;
  switch (b.action) {
    case "read":
    case "unsave":
    case "unlater":
    case "click":
      return id ? { action: b.action, id } : null;
    case "session": {
      const session = parseSession(b.session);
      return session ? { action: "session", session } : null;
    }
    case "later":
      return b.article && typeof b.article === "object"
        ? { action: "later", article: b.article as Article }
        : null;
    case "save":
      return b.article && typeof b.article === "object"
        ? { action: "save", article: b.article as Article }
        : null;
    default:
      return null;
  }
}

export async function POST(req: Request) {
  const action = parse(await req.json().catch(() => null));
  if (!action) return Response.json({ error: "invalid action" }, { status: 400 });
  try {
    return Response.json(await applyUserAction(action));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 });
  }
}
