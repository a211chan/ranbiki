import { useId } from "react";
import {
  MARK_FILLS,
  MARK_GRADIENT,
  MARK_STROKE_WIDTH,
  MARK_STROKES,
  MARK_VIEWBOX,
} from "@/lib/ranbikiMark";

type MarkProps = {
  className?: string;
  /** 指定するとアクセシブルな画像として扱う。省略時は装飾扱い */
  title?: string;
};

/** 三段重ね蘭引マーク（ミント〜ラベンダーのグラデーション線） */
export function RanbikiMark({ className, title }: MarkProps) {
  const gradientId = `ranbiki-grad-${useId().replace(/:/g, "")}`;
  const g = MARK_GRADIENT;
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={gradientId} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={g.from} />
          <stop offset="0.5" stopColor={g.via} />
          <stop offset="1" stopColor={g.to} />
        </linearGradient>
      </defs>
      <g
        stroke={`url(#${gradientId})`}
        strokeWidth={MARK_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {MARK_STROKES.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g fill={`url(#${gradientId})`}>
        {MARK_FILLS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** マーク＋『Ranbiki』ワードマーク */
export function RanbikiLogo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <RanbikiMark className="size-9 shrink-0 drop-shadow-[0_0_10px_rgb(196_181_253/0.35)]" />
      <span className="text-2xl font-semibold tracking-tight text-zinc-50">Ranbiki</span>
    </span>
  );
}
