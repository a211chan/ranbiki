import { ImageResponse } from "next/og";
import {
  MARK_FILLS,
  MARK_GRADIENT,
  MARK_STROKE_WIDTH,
  MARK_STROKES,
  MARK_VIEWBOX,
} from "@/lib/ranbikiMark";

const SIZES = new Set([180, 192, 512]);

export function generateStaticParams() {
  return [...SIZES].map((s) => ({ size: String(s) }));
}

export async function GET(_req: Request, ctx: RouteContext<"/icons/[size]">) {
  const { size: raw } = await ctx.params;
  const size = Number(raw);
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });

  // 三段重ね蘭引マーク。maskable のセーフゾーン（中央80%の円）に収まるよう余白を確保。
  const mark = Math.round(size * 0.62);
  const g = MARK_GRADIENT;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background:
            "radial-gradient(circle at 25% 20%, rgba(129,140,248,0.35), transparent 60%), radial-gradient(circle at 85% 90%, rgba(192,132,252,0.3), transparent 55%), #09090D",
        }}
      >
        <svg width={mark} height={mark} viewBox={MARK_VIEWBOX} fill="none">
          <defs>
            <linearGradient id="g" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor={g.from} />
              <stop offset="0.5" stopColor={g.via} />
              <stop offset="1" stopColor={g.to} />
            </linearGradient>
          </defs>
          <g stroke="url(#g)" strokeWidth={MARK_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
            {MARK_STROKES.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <g fill="url(#g)">
            {MARK_FILLS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
