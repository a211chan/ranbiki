"use client";

import { useState, type CSSProperties } from "react";
import { HERO_TIP } from "@/lib/art";

/** 側管の先。雫が離れる点（viewBox 0 0 320 300） */
const TIP = { x: 231, y: 168 };
/** 雫が落ちる水面の中心 */
const WATER_Y = 272;
/** 差し替え画像（縦横比 4:5）を置く大きさ */
const IMAGE = { width: 232, height: 290 };

/** 先端を原点とした雫 */
const DROP = "M0 0C4 8 8 13 8 19a8 8 0 0 1-16 0C-8 13-4 8 0 0Z";
const GHOSTS = [
  { offset: -12, opacity: 0.3 },
  { offset: -24, opacity: 0.14 },
];

/**
 * 蒸留の一滴の情景。蘭引の先で雫が膨らみ、落ち、水面に波紋が広がる。
 * 蘭引は差し替え画像があればそれを、無ければ（読めなければ）自作の線画を出す。雫・波紋・灯りはいつも SVG で描く
 */
export function StillScene({ image }: { image?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <svg aria-hidden viewBox="0 0 320 300" className="pointer-events-none h-full w-full">
      <defs>
        <radialGradient id="still-glow">
          <stop offset="0" stopColor="#E0A24A" stopOpacity="0.3" />
          <stop offset="1" stopColor="#E0A24A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="still-amber" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F6DDA6" />
          <stop offset="1" stopColor="#D3973E" />
        </linearGradient>
      </defs>
      <circle cx="132" cy="190" r="128" fill="url(#still-glow)" />
      <g fill="none" stroke="#4A6076" strokeWidth="1">
        {[1, 0.72, 0.46, 0.22].map((r) => (
          <ellipse key={r} cx={TIP.x} cy={WATER_Y} rx={82 * r} ry={17 * r} opacity={0.75 - r * 0.45} />
        ))}
      </g>
      {image && !failed ? (
        <image
          href={image}
          x={TIP.x - HERO_TIP.x * IMAGE.width}
          y={TIP.y - HERO_TIP.y * IMAGE.height}
          width={IMAGE.width}
          height={IMAGE.height}
          // 背景を透過していない画像でも、四隅の境目が見えないように端をぼかす（globals.css）
          className="still-image"
          onError={() => setFailed(true)}
        />
      ) : (
        <Ranbiki />
      )}
      <g fill="none" stroke="#E0B15E" strokeWidth="1.5">
        {[1, 0.66, 0.33].map((r, i) => (
          <ellipse
            key={r}
            className="distill-ripple"
            style={{ animationDelay: `${1.4 + i * 0.04}s` }}
            cx={TIP.x}
            cy={WATER_Y}
            rx={84 * r}
            ry={18 * r}
          />
        ))}
      </g>
      <g transform={`translate(${TIP.x} ${TIP.y})`} fill="url(#still-amber)">
        <g className="distill-fall">
          {GHOSTS.map((g) => (
            <path
              key={g.offset}
              className="distill-ghost"
              style={{ "--ghost": g.opacity } as CSSProperties}
              transform={`translate(0 ${g.offset})`}
              d={DROP}
            />
          ))}
          <g className="distill-swell">
            <path className="distill-wobble" d={DROP} />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** 器に散らした白梅の位置と大きさ */
const BLOSSOMS = [
  [112, 92, 1], [150, 104, 0.8], [126, 116, 0.7], [142, 140, 1], [108, 148, 0.75],
  [156, 76, 0.65], [104, 208, 1], [136, 200, 0.75], [160, 216, 0.95], [122, 226, 0.65],
];
const PETALS = [0, 72, 144, 216, 288];

/**
 * 陶製の蘭引。形の決まり: 器は上下二段だけ。上の器は蓋つき、下の器は胴の張った釜。
 * 側管は上の器の下寄りから右下へ1本。輪郭を変えるときも、この3つは崩さない（docs/DESIGN.md 1章）
 */
function Ranbiki() {
  return (
    <g>
      <defs>
        <linearGradient id="still-clay" x1="0" x2="1">
          <stop offset="0" stopColor="#6B5A45" />
          <stop offset="0.35" stopColor="#B59B78" />
          <stop offset="0.65" stopColor="#937A5B" />
          <stop offset="1" stopColor="#4E4234" />
        </linearGradient>
        <linearGradient id="still-brick" x1="0" x2="1">
          <stop offset="0" stopColor="#6E3F32" />
          <stop offset="0.45" stopColor="#A5624B" />
          <stop offset="1" stopColor="#5A342B" />
        </linearGradient>
        <linearGradient id="still-fire" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#F6C667" />
          <stop offset="1" stopColor="#D8582E" stopOpacity="0.35" />
        </linearGradient>
        <g id="still-blossom" fill="#EFE6D2">
          {PETALS.map((deg) => (
            <circle key={deg} cy="-2.9" r="2.1" transform={`rotate(${deg})`} />
          ))}
          <circle r="1.2" fill="#8A7144" />
        </g>
      </defs>

      {/* 湯気 */}
      <g fill="none" stroke="#C5C1B7" strokeLinecap="round" opacity="0.22">
        <path strokeWidth="4" d="M190 128c-12-14 12-22 2-40s8-22 2-36" />
        <path strokeWidth="3" d="M76 150c-10-12 9-18 2-32s6-18 0-30" />
      </g>

      {/* 七輪と火 */}
      <ellipse cx="132" cy="279" rx="66" ry="7" fill="#0B1118" opacity="0.6" />
      <path d="M82 252h100l-4 26H86Z" fill="url(#still-brick)" />
      <ellipse cx="132" cy="252" rx="50" ry="7" fill="#C9B79A" />
      <ellipse cx="132" cy="251" rx="40" ry="5" fill="#3A1E16" />

      <g stroke="#2E261C" strokeWidth="1.2" strokeLinejoin="round">
        {/* 下の器（釜）と耳 */}
        <circle cx="82" cy="204" r="6" fill="#6B5A45" />
        <circle cx="182" cy="204" r="6" fill="#4E4234" />
        <path d="M100 184C84 190 78 202 78 214c0 17 14 30 30 32h48c16-2 30-15 30-32 0-12-6-24-22-30Z" fill="url(#still-clay)" />
        {/* 側管（上の器の下寄りから右下へ） */}
        <path d="M164 134c12 3 48 18 67 26q3 5-1 9c-22-5-50-10-66-12Z" fill="url(#still-clay)" />
        {/* 上の器と耳 */}
        <circle cx="93" cy="84" r="6" fill="#6B5A45" />
        <circle cx="171" cy="84" r="6" fill="#4E4234" />
        <path d="M99 178 94 98c-1-22 14-36 38-36s39 14 38 36l-5 80Z" fill="url(#still-clay)" />
        {/* 蓋 */}
        <circle cx="132" cy="44" r="5" fill="#B59B78" />
        <path d="M102 64c4-10 16-15 30-15s26 5 30 15q-30 7-60 0Z" fill="url(#still-clay)" />
        {/* 上下の器の合わせ目 */}
        <path d="M96 176q36 8 72 0v8q-36 8-72 0Z" fill="url(#still-clay)" />
      </g>
      {/* 釜の底をなめる火 */}
      <path d="M92 253c-2-8 4-10 4-17 6 5 6 10 9 11 1-6 6-7 6-13 6 5 6 10 10 12 2-6 7-7 8-13 5 5 5 11 9 13 2-6 7-6 8-12 5 5 5 10 9 12 2-5 6-5 7-10 6 6 7 11 5 17-14 7-61 7-75 0Z" fill="url(#still-fire)" />
      <path d="M108 88c-3 20 0 50 3 74" fill="none" stroke="#F3EBDA" strokeWidth="4" strokeLinecap="round" opacity="0.18" />
      {BLOSSOMS.map(([x, y, s]) => (
        <use key={`${x}-${y}`} href="#still-blossom" transform={`translate(${x} ${y}) scale(${s})`} />
      ))}
    </g>
  );
}
