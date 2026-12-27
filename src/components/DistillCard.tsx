"use client";

import { ArrowRight, Clock, ExternalLink, RotateCcw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { articleHook } from "@/lib/interest";
import type { Article, DistillDrop } from "@/lib/types";
import { useCategories } from "./CategoryContext";
import { CategoryPill } from "./CategoryPill";
import { HookNote } from "./HookNote";
import { RanbikiLogo } from "./RanbikiLogo";
import { ScoreStamp } from "./ScoreStamp";
import { StillScene } from "./StillScene";

const SPEEDS = [0.5, 1, 1.5] as const;
const SPEED_KEY = "ranbiki:distill:speed";

function savedSpeed(): number {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.find((s) => s === v) ?? 1;
  } catch {
    return 1;
  }
}

const SLOT_LABEL = { morning: "朝", noon: "昼", evening: "夜" } as const;

/** 抽選は無作為なので「最高」とは書かず、どの更新から選んだかだけを伝える */
function origin({ slot, drawnAt }: DistillDrop): string {
  const time = drawnAt ? new Date(drawnAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : "";
  return `${slot ? SLOT_LABEL[slot] : "今日"}の更新から選んだ一本${time && `（${time}）`}`;
}

interface Props {
  /** 今日の一滴。無いとき（下のメニューから開いたとき）は empty に理由を入れる */
  drop: DistillDrop | null;
  empty: string | null;
  /** 差し替え画像（public/art/ranbiki-hero） */
  image?: string;
  /** すでに「あとで読む」に入っている */
  later: boolean;
  onSkip: () => void;
  onLater: (article: Article) => void;
  onOpenOriginal: (article: Article) => void;
}

/**
 * 起動時に1日1本だけ出す「蒸留の一滴」。雫が膨らみ、落ち、波紋が広がって記事のカードが現れる（約2.6秒）。
 * 動きは SVG と CSS だけ（globals.css の distill-*）。「動きを減らす」設定では、すぐカードを出す。
 */
export function DistillCard({ drop, empty, image, later, onSkip, onLater, onOpenOriginal }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  // 取得できた後に端末上でだけ描画されるので、最初から保存済みの速度を読んでよい
  const [speed, setSpeed] = useState(savedSpeed);

  // 再生中に速度を変えても、いまの位置から続ける
  useLayoutEffect(() => {
    for (const a of rootRef.current?.getAnimations({ subtree: true }) ?? []) {
      if (a instanceof CSSAnimation) a.playbackRate = speed;
    }
  }, [speed, run]);

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onSkip();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  const changeSpeed = (next: number) => {
    setSpeed(next);
    try {
      localStorage.setItem(SPEED_KEY, String(next));
    } catch {
      /* 覚えられなくても、今回の再生には効く */
    }
  };
  const replay = () => {
    setRun((n) => n + 1);
    rootRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="distill-title"
      tabIndex={-1}
      // 背景はぼかさず一色にして、動いている間の描き直しを軽くする
      className="fixed inset-0 z-50 bg-ink outline-none"
    >
      <div className="mx-auto flex h-full w-full max-w-xl flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="flex shrink-0 items-center justify-between">
          <RanbikiLogo />
          <button
            type="button"
            onClick={onSkip}
            className="flex min-h-11 items-center gap-1 rounded-lg border border-line bg-surface px-3.5 text-xs font-semibold text-zinc-200 transition-colors hover:text-zinc-50"
          >
            {drop ? "スキップして一覧へ" : "一覧へ"}
            <ArrowRight aria-hidden className="size-3.5" />
          </button>
        </div>
        <div key={run} className={`flex min-h-0 flex-1 flex-col ${drop ? "" : "distill-idle"}`}>
          <div className="min-h-36 flex-1">
            <StillScene image={image} />
          </div>
          <div className="shrink-0 pt-1 pb-3 text-center">
            <h2 className="font-serif text-[1.65rem] leading-tight font-semibold text-gold-100">本日の蒸留の一滴</h2>
            {drop && <p className="mt-1 text-xs text-zinc-400">{origin(drop)}</p>}
          </div>
          {drop ? (
            <div className="distill-card flex min-h-0 flex-col">
              <DropArticle article={drop.article} later={later} onLater={onLater} onOpenOriginal={onOpenOriginal} />
              <div className="distill-replay mt-2 flex shrink-0 items-center justify-between">
                <button
                  type="button"
                  onClick={replay}
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs text-zinc-300 transition-colors hover:text-zinc-50"
                >
                  <RotateCcw className="size-3.5" />
                  もう一度再生
                </button>
                <div role="group" aria-label="再生速度" className="flex text-xs tabular-nums">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => changeSpeed(s)}
                      aria-pressed={s === speed}
                      className={`px-3 py-2 transition-colors ${s === speed ? "text-gold-300" : "text-zinc-400 hover:text-zinc-200"}`}
                    >
                      {s.toFixed(1)}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p id="distill-title" className="px-6 pb-16 text-center text-sm leading-relaxed text-zinc-300">
              {empty}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function DropArticle({
  article,
  later,
  onLater,
  onOpenOriginal,
}: Pick<Props, "later" | "onLater" | "onOpenOriginal"> & { article: Article }) {
  const meta = useCategories().meta(article.category);
  const hook = articleHook(article);
  // hook を要約の1文目で補ったときは、同じ文を二重に出さない
  const summary = article.hook || !article.summary.startsWith(hook) ? article.summary : article.summary.slice(hook.length).replace(/^。\s*/, "");

  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain rounded-xl border-[1.5px] border-gold-400/80 bg-surface p-4">
      <div className="flex gap-3.5">
        <ScoreStamp score={article.score} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <CategoryPill meta={meta} />
            <span className="truncate">{article.source}</span>
          </div>
          <h3 id="distill-title" className="mt-2 font-serif text-lg leading-snug font-semibold text-zinc-50">
            {article.title}
          </h3>
        </div>
      </div>
      {hook && <HookNote className="mt-3">{hook}</HookNote>}
      {summary && <p className="mt-3 text-sm leading-relaxed text-zinc-300">{summary}</p>}
      <div className="mt-4 flex gap-3">
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpenOriginal(article)}
          className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-gold-400 text-sm font-semibold text-zinc-950 transition-transform active:scale-[0.97]"
        >
          元記事へ
          <ExternalLink className="size-4" />
        </a>
        <button
          type="button"
          onClick={() => onLater(article)}
          disabled={later}
          className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line text-sm font-semibold text-zinc-200 transition-transform active:scale-95 disabled:text-zinc-400"
        >
          <Clock className="size-4" />
          {later ? "追加済み" : "あとで読む"}
        </button>
      </div>
    </div>
  );
}
