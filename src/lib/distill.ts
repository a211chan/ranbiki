import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR, normalizeArticle } from "./data";
import type { Article, DistillDrop } from "./types";
import { getUserState } from "./userState";

/** 蒸留の一滴。抽選は scripts/distill.py、ここでは閉じたかどうか（dismissed）だけを書く（Git管理外） */
const STATE_FILE = path.join(DATA_DIR, "distill_state.json");

interface StoredState {
  date?: string;
  slot?: string;
  articleId?: string;
  dismissed?: boolean;
  dismissed_at?: string;
  drawn_at?: string;
  article?: Partial<Article>;
}

/** Mac mini のローカル日付（YYYY-MM-DD。抽選側と同じ数え方） */
function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function load(): Promise<StoredState> {
  try {
    const raw = JSON.parse(await fs.readFile(STATE_FILE, "utf8")) as StoredState | null;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {}; // まだ抽選していない・読めないときは、出さないだけにする
  }
}

const SLOTS = ["morning", "noon", "evening"] as const;

/**
 * 今日の一滴。起動時（again なし）は、まだ閉じておらず記事にも触れていないときだけ返す。
 * 下のメニューの「蒸留」から見直すとき（again）は、閉じた後でも返す
 */
export async function getDrop(again = false): Promise<DistillDrop | null> {
  const state = await load();
  if (state.date !== today() || !state.article || (state.dismissed && !again)) return null;
  const article = normalizeArticle(state.article);
  if (!article) return null;
  if (!again) {
    const user = await getUserState();
    if (user.read.includes(article.id) || [...user.saved, ...user.later].some((a) => a.id === article.id)) return null;
  }
  return {
    date: state.date,
    slot: SLOTS.find((s) => s === state.slot) ?? null,
    drawnAt: state.drawn_at ?? null,
    article,
  };
}

/** 今日の一滴を引いた時刻（設定画面用） */
export async function drawnToday(): Promise<string | null> {
  const state = await load();
  return state.date === today() ? (state.drawn_at ?? null) : null;
}

let queue: Promise<unknown> = Promise.resolve();

/** 今日はもう出さない。日付の違う（抽選で入れ替わった後の）要求は無視する */
export function dismissDrop(date: string): Promise<void> {
  const run = queue.then(async () => {
    const state = await load();
    if (state.date !== date || state.dismissed) return;
    const next: StoredState = { ...state, dismissed: true, dismissed_at: new Date().toISOString() };
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
    await fs.rename(tmp, STATE_FILE);
  });
  queue = run.catch(() => {});
  return run;
}
