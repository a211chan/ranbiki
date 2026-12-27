/**
 * 画面の見出しに添える蘭引の線画。上下二段の器と、上の器から右下へ伸びる側管、その先の雫。
 * アプリアイコンの三段のマーク（src/lib/ranbikiMark.ts）とは別の、画面用の小さな絵
 */
export function StillMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* 蓋とつまみ */}
      <path d="M12 10.5C12.8 8 15.6 6.5 19 6.5S25.2 8 26 10.5ZM17.5 6.5a1.5 1.5 0 1 1 3 0" />
      {/* 上の器 */}
      <path d="M12 10.5C9.8 12.5 9 15 9.3 18L10.3 26H27.7L28.7 18C29 15 28.2 12.5 26 10.5" />
      {/* 側管 */}
      <path d="M28.5 20 39 24.5V27.5L28 24" />
      {/* 下の器 */}
      <path d="M11 26C7 28.5 5.5 31.5 5.5 34.5 5.5 39 9 42.5 13 42.5H25C29 42.5 32.5 39 32.5 34.5 32.5 31.5 31 28.5 27 26" />
      <path d="M39 31.5C40.7 34 41.5 35.3 41.5 36.7a2.5 2.5 0 0 1-5 0C36.5 35.3 37.3 34 39 31.5Z" className="text-gold-300" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** 線画＋「蘭引」。画面名があれば「/ 設定」のように続ける */
export function RanbikiLogo({ screen }: { screen?: string }) {
  return (
    <span className="flex items-center gap-2.5 text-gold-100">
      <StillMark className="size-10 shrink-0" />
      <span className="font-serif text-[1.65rem] leading-none font-semibold tracking-wide">蘭引</span>
      {screen && <span className="font-serif text-base font-semibold text-zinc-200">/ {screen}</span>}
    </span>
  );
}
