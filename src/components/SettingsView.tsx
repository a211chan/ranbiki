"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Droplets,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Rss,
  Sparkles,
  Star,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { relativeTime } from "@/lib/format";
import { RELEASE } from "@/lib/release";
import type { GeminiTestResult, ScheduleRun, ScheduleSlot, SettingsStatus } from "@/lib/types";
import { apiFetch, useOffline } from "./connection";
import { NotifySettings } from "./NotifySettings";

interface Props {
  /** 「今すぐ取得」 */
  onFetchNow: () => void;
  fetchRunning: boolean;
  onManageFollows: () => void;
  onManageFeeds: () => void;
  proposalCount: number;
}

const SLOT_LABEL: Record<ScheduleSlot["name"], string> = { morning: "朝", noon: "昼", evening: "夜" };
const PLANNED_BY: Record<string, string> = {
  ai: "AIが閲覧傾向から決定",
  stats: "閲覧の記録から決定",
  default: "既定の時刻（記録がたまるとAIが調整）",
};

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

function dayAndClock(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const prefix = d.toDateString() === today.toDateString() ? "今日" : "明日";
  return `${prefix} ${clock(iso)}`;
}

/** 設定とチェック。AI（APIキー・モデル）、自動更新、データ、ログ、アプリ情報 */
export function SettingsView({ onFetchNow, fetchRunning, onManageFollows, onManageFeeds, proposalCount }: Props) {
  const offline = useOffline();
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/settings", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setStatus((await res.json()) as SettingsStatus);
      setLoadError(null);
    } catch {
      setLoadError("設定を読み込めませんでした（Mac mini に接続できているか確認してください）");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 開いたとき・取得が終わったときに最新を読む
    void load();
  }, [load, fetchRunning]);

  if (loadError && !status) return <p className="py-10 text-center text-sm text-shu-100">{loadError}</p>;
  if (!status) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-6 animate-spin text-zinc-500" />
      </div>
    );
  }
  return (
    <div className="space-y-5 pb-2">
      <Section title="稼働状況と接続">
        <Checklist status={status} offline={offline} />
        <GeminiSection status={status} onChanged={load} />
      </Section>
      <SheetSection status={status} />
      <ScheduleSection status={status} onChanged={setStatus} onFetchNow={onFetchNow} fetchRunning={fetchRunning} />
      <Section title="通知（この端末）">
        <NotifySettings slots={status.schedule.slots} />
      </Section>
      <DataSection
        status={status}
        onManageFollows={onManageFollows}
        onManageFeeds={onManageFeeds}
        proposalCount={proposalCount}
      />
      <LogSection lines={status.fetchLog} />
      <AppSection status={status} />
    </div>
  );
}

// ------------------------------------------------------------------ 共通部品

/** 見出しと細い罫線で区切った1枚の台帳 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface px-4 pt-3 pb-4">
      <h2 className="border-b border-line pb-2.5 font-serif text-[15px] font-semibold text-gold-100">{title}</h2>
      <div className="pt-1">{children}</div>
    </section>
  );
}

type Level = "ok" | "warn" | "pending";

function StatusIcon({ level }: { level: Level }) {
  if (level === "ok") return <CheckCircle2 className="size-4 shrink-0 text-emerald-300" />;
  if (level === "warn") return <AlertTriangle className="size-4 shrink-0 text-shu-300" />;
  return <CircleDashed className="size-4 shrink-0 text-zinc-500" />;
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3 border-b border-line/70 py-2 text-[13px]">
      <span className="w-28 shrink-0 text-zinc-400">{label}</span>
      <span className="min-w-0 flex-1 leading-relaxed text-zinc-100">{value}</span>
    </div>
  );
}

function Notice({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={`mt-3 rounded-xl px-3 py-2 text-xs leading-relaxed ${ok ? "bg-emerald-300/10 text-emerald-100" : "bg-shu-300/10 text-shu-100"}`}>
      {children}
    </p>
  );
}

// ------------------------------------------------------------------ チェック一覧

function Checklist({ status, offline }: { status: SettingsStatus; offline: boolean }) {
  const { schedule, data } = status;
  const fetchedHoursAgo = data.generatedAt ? (Date.parse(status.checkedAt) - Date.parse(data.generatedAt)) / 3_600_000 : Infinity;
  const items: { level: Level; label: string; detail: string }[] = [
    {
      level: offline ? "warn" : "ok",
      label: "Mac mini 接続",
      detail: offline ? "接続できません（Tailscale を確認）" : "オンライン",
    },
    {
      level: schedule.agentLoaded === false ? "warn" : schedule.slots.length ? "ok" : "pending",
      label: "自動更新",
      detail:
        schedule.agentLoaded === false
          ? "常駐が登録されていません（npm run service:install）"
          : schedule.next
            ? `次回 ${dayAndClock(schedule.next.at)}（${SLOT_LABEL[schedule.next.name]}）`
            : "初回の計画待ち（15分以内に決まります）",
    },
    {
      level: data.isDummy ? "warn" : fetchedHoursAgo > 12 ? "warn" : "ok",
      label: "最終取得",
      detail: data.isDummy
        ? "まだ取得していません"
        : data.generatedAt
          ? `${relativeTime(data.generatedAt)} · ${data.articles}件`
          : "不明",
    },
  ];
  return items.map((it) => (
    <Row
      key={it.label}
      label={it.label}
      value={
        <span className="flex items-center gap-2">
          <StatusIcon level={it.level} />
          {it.detail}
        </span>
      }
    />
  ));
}

// ------------------------------------------------------------------ スプレッドシート

/** 同期はバッチが別に行う。ここは直近の結果を見せるだけで、失敗していてもほかの操作は変わらない */
function SheetSection({ status }: { status: SettingsStatus }) {
  const { sheet, data } = status;
  const last = data.sheetSync;
  return (
    <Section title="NotebookLM・スプレッドシート連携">
      <Row label="連携状態" value={sheet.configured ? "有効（GAS 経由）" : "未設定"} />
      {sheet.configured ? (
        <>
          <Row label="同期" value={`1日1回・${sheet.time} 以降`} />
          <Row label="対象" value="保存した記事と、関心度85以上の記事" />
          {sheet.tabs.length > 0 && <Row label="シートのタブ" value={sheet.tabs.join("、")} />}
          <Row label="送った記事" value={`${sheet.total}件`} />
          <Row
            label="直近の結果"
            value={
              !last ? (
                "まだ同期していません"
              ) : last.result === "ok" ? (
                `${relativeTime(last.at)} · ${last.sent}件追記`
              ) : (
                <span className="text-shu-200">{last.message || "同期に失敗しました"}（次の回にやり直します）</span>
              )
            }
          />
        </>
      ) : (
        <p className="pt-3 text-xs leading-relaxed text-zinc-400">
          使うときは、リポジトリの docs/sheet-sync.md の手順で設定します。設定しなくても、ほかの機能はそのまま使えます。
        </p>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------ AI

function GeminiSection({ status, onChanged }: { status: SettingsStatus; onChanged: () => Promise<void> }) {
  const { gemini } = status;
  const [editing, setEditing] = useState(!gemini.configured);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"test" | "save" | "model" | null>(null);
  const [result, setResult] = useState<GeminiTestResult | null>(null);
  const [model, setModel] = useState(gemini.model);

  async function call(body: Record<string, string>): Promise<GeminiTestResult> {
    try {
      const res = await apiFetch("/api/settings/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await res.json()) as GeminiTestResult;
    } catch {
      return { ok: false, message: "Mac mini に接続できませんでした" };
    }
  }

  async function test() {
    setBusy("test");
    setResult(await call({ action: "test" }));
    setBusy(null);
  }

  async function saveKey(e: FormEvent) {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy("save");
    const r = await call({ action: "save", key: key.trim(), ...(model !== gemini.model && { model }) });
    setResult(r);
    setBusy(null);
    if (r.ok) {
      setKey("");
      setEditing(false);
      await onChanged();
    }
  }

  async function saveModel(next: string) {
    setModel(next);
    if (!gemini.configured || next === gemini.model) return;
    setBusy("model");
    const r = await call({ action: "save", model: next });
    setResult(r);
    setBusy(null);
    if (r.ok) await onChanged();
    else setModel(gemini.model);
  }

  const models = result?.models?.length ? result.models : [gemini.model];

  return (
    <>
      <Row
        label="APIキー"
        value={
          gemini.configured ? (
            <span className="text-emerald-200">設定済み</span>
          ) : (
            <span className="text-shu-200">未設定（ダミー記事のまま）</span>
          )
        }
      />
      <Row
        label="モデル"
        value={
          <select
            value={model}
            onChange={(e) => void saveModel(e.target.value)}
            disabled={busy !== null}
            aria-label="使用するモデル"
            className="max-w-48 truncate rounded-lg border border-line bg-ink px-2 py-1 text-sm text-zinc-100"
          >
            {[...new Set([gemini.model, ...models])].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        }
      />
      {!result?.models && gemini.configured && (
        <p className="text-right text-[11px] text-zinc-500">「接続テスト」で使えるモデルの一覧を読み込みます</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {gemini.configured && (
          <button
            type="button"
            onClick={() => void test()}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/15 disabled:opacity-60"
          >
            {busy === "test" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            接続テスト
          </button>
        )}
        {gemini.configured && !editing && gemini.editable && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
          >
            <KeyRound className="size-3.5" />
            APIキーを変更
          </button>
        )}
      </div>

      {editing && gemini.editable && (
        <form onSubmit={saveKey} className="mt-3 space-y-2">
          <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-zinc-400">
            <li>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-gold-200 underline-offset-2 hover:underline"
              >
                Google AI Studio <ExternalLink className="size-3" />
              </a>
              で「APIキーを作成」してコピー
            </li>
            <li>下に貼り付けて「確認して保存」（Google に問い合わせて有効なときだけ保存します）</li>
          </ol>
          <div className="flex gap-2">
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="APIキーを貼り付け"
              autoComplete="off"
              spellCheck={false}
              aria-label="Gemini APIキー"
              className="min-w-0 flex-1 rounded-xl border border-line bg-black/30 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-gold-300/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!key.trim() || busy !== null}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-gold-400 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-40"
            >
              {busy === "save" && <Loader2 className="size-4 animate-spin" />}
              確認して保存
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            キーは Mac mini の設定ファイル（Git管理外・本人のみ読み書き可）に保存され、画面には二度と表示しません。
          </p>
          {gemini.configured && (
            <button type="button" onClick={() => setEditing(false)} className="text-xs text-zinc-500 hover:text-zinc-300">
              キャンセル
            </button>
          )}
        </form>
      )}
      {!gemini.editable && (
        <Notice ok={false}>設定ファイルに書き込めないため、アプリからはキーを変更できません。</Notice>
      )}
      {result && <Notice ok={result.ok}>{result.message}</Notice>}
    </>
  );
}

// ------------------------------------------------------------------ 自動更新

function runLabel(run: ScheduleRun | undefined): { level: Level; text: string } {
  if (!run) return { level: "pending", text: "予定" };
  if (run.result === "ok") return { level: "ok", text: `${clock(run.at)} 取得済み` };
  if (run.result === "busy") return { level: "ok", text: run.note ?? "手動の取得を利用" };
  if (run.result === "skipped") return { level: "pending", text: run.note ?? "見送り" };
  return { level: "warn", text: `失敗（${clock(run.at)}）· ログを確認` };
}

function ScheduleSection({
  status,
  onChanged,
  onFetchNow,
  fetchRunning,
}: {
  status: SettingsStatus;
  onChanged: (s: SettingsStatus) => void;
  onFetchNow: () => void;
  fetchRunning: boolean;
}) {
  const { schedule } = status;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function replan() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/settings/schedule", { method: "POST" });
      if (!res.ok) throw new Error();
      onChanged((await res.json()) as SettingsStatus);
    } catch {
      setError("更新時刻を決め直せませんでした");
    } finally {
      setBusy(false);
    }
  }

  const slots = [...schedule.slots].sort((a, b) => a.time.localeCompare(b.time));

  return (
    <Section title="自動更新（1日3回）">
      {slots.length ? (
        <ul className="divide-y divide-line">
          {slots.map((s) => {
            const r = runLabel(schedule.today[s.name]);
            return (
              <li key={s.name} className="py-2.5">
                <div className="flex items-center gap-3">
                  <span className="w-6 text-sm font-semibold text-zinc-300">{SLOT_LABEL[s.name]}</span>
                  <span className="font-serif text-lg font-semibold tabular-nums text-gold-200">{s.time}</span>
                  <span className="ml-auto flex items-center gap-1.5 text-xs text-zinc-400">
                    <StatusIcon level={r.level} />
                    {r.text}
                  </span>
                </div>
                {s.reason && <p className="mt-0.5 pl-9 text-[11px] leading-relaxed text-zinc-500">{s.reason}</p>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pt-3 text-sm text-zinc-400">まだ計画がありません。下のボタンで今すぐ決められます。</p>
      )}

      <Row
        label="蒸留の一滴"
        value={status.distilledAt ? `今日の分は ${clock(status.distilledAt)} に抽選済み` : "1日1回、更新のあとに1本選びます"}
      />
      <div className="mt-3 space-y-0.5 text-[11px] leading-relaxed text-zinc-500">
        {schedule.plannedBy && (
          <p>
            {PLANNED_BY[schedule.plannedBy]}
            {schedule.plannedAt && ` · ${relativeTime(schedule.plannedAt)}`}
            {schedule.sessionsUsed > 0 && ` · 閲覧記録${schedule.sessionsUsed}回分`}
          </p>
        )}
        {schedule.summary && <p>{schedule.summary}</p>}
        <p>毎日1回、直近30日の「アプリを開いた時刻」から見直します。開く少し前に取得が終わるように合わせます。</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void replan()}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/15 disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          いまの閲覧傾向で見直す
        </button>
        <button
          type="button"
          onClick={onFetchNow}
          disabled={fetchRunning}
          className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs text-gold-100 hover:bg-gold-300/10 disabled:opacity-60"
        >
          {fetchRunning ? <Loader2 className="size-3.5 animate-spin" /> : <Droplets className="size-3.5" />}
          {fetchRunning ? "取得中…" : "今すぐ取得"}
        </button>
      </div>
      {schedule.agentLoaded === false && (
        <Notice ok={false}>
          自動更新の常駐（launchd）が登録されていません。Mac mini で <code>npm run service:install</code> を実行してください。
        </Notice>
      )}
      {error && <Notice ok={false}>{error}</Notice>}
    </Section>
  );
}

// ------------------------------------------------------------------ データ・ログ・アプリ情報

function DataSection({
  status,
  onManageFollows,
  onManageFeeds,
  proposalCount,
}: {
  status: SettingsStatus;
  onManageFollows: () => void;
  onManageFeeds: () => void;
  proposalCount: number;
}) {
  const { data } = status;
  return (
    <Section title="データ管理">
      <Row
        label="フィードの記事"
        value={`${data.articles}件${data.isDummy ? "（ダミー）" : ""}${data.generatedAt ? ` · ${relativeTime(data.generatedAt)}` : ""}`}
      />
      <Row label="購読フィード" value={`${data.feeds}件`} />
      <Row label="フォロー中" value={`${data.follows}サイト · 記事${data.readerItems}件`} />
      <Row label="嗜好プロファイル" value={`${data.preferencesChars}文字`} />
      <Row label="閲覧記録" value={`${data.sessions}回分`} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onManageFeeds}
          className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-gold-100 hover:bg-gold-300/15"
        >
          <Rss className="size-3.5" />
          購読フィードを管理
          {proposalCount > 0 && (
            <span className="rounded-full bg-gold-400 px-1.5 text-[10px] font-semibold text-zinc-950">
              提案 {proposalCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onManageFollows}
          className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-gold-100 hover:bg-gold-200/15"
        >
          <Star className="size-3.5" />
          フォローするサイトを管理
        </button>
      </div>
    </Section>
  );
}

function LogSection({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-zinc-400"
      >
        取得ログ（直近{lines.length}行）
        <ChevronDown className={`ml-auto size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-line bg-black/40 p-3 text-[10px] leading-relaxed whitespace-pre-wrap text-zinc-400">
          {lines.length ? lines.join("\n") : "ログはまだありません"}
        </pre>
      )}
    </section>
  );
}

function AppSection({ status }: { status: SettingsStatus }) {
  const { app } = status;
  return (
    <section className="space-y-0.5 px-1 text-[11px] text-zinc-500">
      <p>
        Ranbiki {RELEASE.name} －{RELEASE.reading}－ {RELEASE.version}
        {app.commit && ` (${app.commit})`}
        {app.builtAt && ` · ビルド ${relativeTime(app.builtAt)}`} · サーバー起動 {relativeTime(app.startedAt)} · Node{" "}
        {app.node}
      </p>
    </section>
  );
}
