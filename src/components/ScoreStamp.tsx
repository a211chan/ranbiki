import { interestTier, kanjiScore } from "@/lib/interest";

/**
 * 朱印風の関心度。大（85以上）は漢数字と「特濃」の二段、ほかは数字だけ。
 * 数字は読み上げにも「関心度 94」として伝える
 */
export function ScoreStamp({ score, small = false }: { score: number; small?: boolean }) {
  const strong = !small && interestTier(score) === "feature";
  return (
    <span
      className={`inline-flex shrink-0 -rotate-2 self-start flex-col items-center justify-center rounded-[5px] border-[1.5px] border-shu-400 font-serif leading-none font-semibold text-shu-400 outline-1 -outline-offset-[4px] outline-shu-400/30 ${
        strong ? "min-w-12 gap-1 px-1.5 py-1.5" : small ? "size-7 text-sm" : "size-11 text-xl"
      }`}
    >
      <span className="sr-only">関心度 {score}</span>
      {strong ? (
        <>
          <span aria-hidden className="text-[13px]">{kanjiScore(score)}</span>
          <span aria-hidden className="h-px w-full bg-shu-400/60" />
          <span aria-hidden className="text-[13px]">特濃</span>
        </>
      ) : (
        <span aria-hidden className="tabular-nums">{score}</span>
      )}
    </span>
  );
}
