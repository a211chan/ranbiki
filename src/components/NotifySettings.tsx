"use client";

import { BellOff, BellRing, Loader2, Send } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { NotifyPrefs, PushStatus, ScheduleSlot } from "@/lib/types";
import { apiFetch } from "./connection";

/**
 * 通知の設定（欲しい人だけ）。端末ごとに「この端末で受け取る」をオンにし、
 * 朝・昼・夜の更新完了、フォローの新着、「今日のまとめ」から受け取るものを選ぶ。まとめは時刻も選べる。
 */

const SLOTS: { key: ScheduleSlot["name"]; label: string }[] = [
  { key: "morning", label: "朝" },
  { key: "noon", label: "昼" },
  { key: "evening", label: "夜" },
];

/** まとめの時刻の候補（自動更新の確認が15分ごとなので30分刻み） */
const DIGEST_TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30; // 6:00〜23:30
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

type Support =
  | { ok: true; registration: ServiceWorkerRegistration }
  | { ok: false; reason: "insecure" | "ios-browser" | "unsupported" | "no-sw" };

function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function detectSupport(): Promise<Support> {
  if (!window.isSecureContext) return { ok: false, reason: "insecure" };
  if (isIos() && !isStandalone()) return { ok: false, reason: "ios-browser" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, reason: "unsupported" };
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return { ok: false, reason: "no-sw" };
  return { ok: true, registration };
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || isIos()) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "ブラウザ";
}

/** base64url の公開鍵を pushManager.subscribe が受け取る形にする */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function callPush<T>(body: Record<string, unknown>): Promise<T> {
  const res = await apiFetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || "Mac mini に接続できませんでした");
  return json;
}

const UNSUPPORTED: Record<Exclude<Support, { ok: true }>["reason"], string> = {
  insecure: "通知は HTTPS で開いたときだけ使えます（Tailscale の https:// のアドレスで開いてください）。",
  "ios-browser":
    "iPhone・iPad では、Safari の共有ボタンから「ホーム画面に追加」し、ホーム画面のアイコンから開くと設定できます（iOS 16.4 以降）。",
  unsupported: "このブラウザは通知（Web Push）に対応していません。",
  "no-sw": "アプリの準備がまだ終わっていません。本番ビルド（npm run build → start）で開き直してください。",
};

function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-gold-300/80" : "bg-white/10"}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-zinc-50 shadow transition-transform ${checked ? "translate-x-4" : ""}`}
      />
    </button>
  );
}

function Line({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-zinc-200">{title}</p>
        {sub && <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

function Message({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={`mt-3 rounded-xl px-3 py-2 text-xs leading-relaxed ${ok ? "bg-emerald-300/10 text-emerald-100" : "bg-shu-300/10 text-shu-100"}`}>
      {children}
    </p>
  );
}

export function NotifySettings({ slots }: { slots: ScheduleSlot[] }) {
  const [support, setSupport] = useState<Support | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState<"on" | "off" | "save" | "test" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const s = await detectSupport();
    setSupport(s);
    if (!s.ok) return;
    const current = await s.registration.pushManager.getSubscription();
    setSub(current);
    try {
      setStatus(await callPush<PushStatus>({ action: "status", endpoint: current?.endpoint }));
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 開いたときに端末の対応状況と登録を読む
    void load();
  }, [load]);

  if (!support) {
    return (
      <div className="flex justify-center py-4">
        <Loader2 className="size-5 animate-spin text-zinc-500" />
      </div>
    );
  }
  if (!support.ok) return <p className="text-xs leading-relaxed text-zinc-400">{UNSUPPORTED[support.reason]}</p>;

  const registration = support.registration;
  const prefs = sub && status?.prefs ? status.prefs : null;
  const denied = typeof Notification !== "undefined" && Notification.permission === "denied";

  async function turnOn() {
    if (!status) return;
    setBusy("on");
    setMessage(null);
    try {
      // 許可の確認は、ボタンを押した直後に出す必要がある（iOS の条件）
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("通知が許可されませんでした");
      const created =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(status.publicKey) }));
      const next = await callPush<PushStatus>({
        action: "save",
        subscription: created.toJSON(),
        prefs: status.prefs ?? undefined,
        label: deviceLabel(),
      });
      setSub(created);
      setStatus(next);
      setMessage({ ok: true, text: "この端末で通知を受け取ります。受け取る種類を選んでください" });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message || "通知をオンにできませんでした" });
    } finally {
      setBusy(null);
    }
  }

  async function turnOff() {
    if (!sub) return;
    setBusy("off");
    setMessage(null);
    try {
      const next = await callPush<PushStatus>({ action: "remove", endpoint: sub.endpoint });
      await sub.unsubscribe().catch(() => false);
      setSub(null);
      setStatus(next);
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function update(patch: Partial<NotifyPrefs>) {
    if (!sub || !prefs) return;
    const nextPrefs = { ...prefs, ...patch };
    setStatus((s) => (s ? { ...s, prefs: nextPrefs } : s));
    setBusy("save");
    try {
      setStatus(await callPush<PushStatus>({ action: "save", subscription: sub.toJSON(), prefs: nextPrefs }));
    } catch (e) {
      setStatus((s) => (s ? { ...s, prefs } : s));
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    if (!sub) return;
    setBusy("test");
    setMessage(null);
    try {
      const r = await callPush<{ ok: boolean; message: string }>({ action: "test", endpoint: sub.endpoint });
      setMessage({ ok: r.ok, text: r.message });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (!prefs) {
    return (
      <div>
        <p className="text-xs leading-relaxed text-zinc-400">
          更新の完了や1日のまとめを、この端末に通知できます。使わなければオフのままで大丈夫です。
          {status && status.devices > 0 && `（ほかに${status.devices}台が受け取っています）`}
        </p>
        <button
          type="button"
          onClick={() => void turnOn()}
          disabled={busy !== null || denied || !status}
          className="mt-3 flex items-center gap-1.5 rounded-lg bg-gold-400 px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-40"
        >
          {busy === "on" ? <Loader2 className="size-3.5 animate-spin" /> : <BellRing className="size-3.5" />}
          この端末で通知を受け取る
        </button>
        {denied && (
          <Message ok={false}>
            この端末で Ranbiki の通知がブロックされています。端末の設定（通知）で許可してから、もう一度開いてください。
          </Message>
        )}
        {message && <Message ok={message.ok}>{message.text}</Message>}
      </div>
    );
  }

  const slotTime = (name: ScheduleSlot["name"]) => slots.find((s) => s.name === name)?.time;
  const perDay = SLOTS.filter((s) => prefs[s.key]).length + (prefs.follow ? SLOTS.length : 0) + (prefs.digest ? 1 : 0);
  const disabled = busy === "on" || busy === "off";

  return (
    <div>
      <div className="divide-y divide-line">
        {SLOTS.map((s) => {
          const t = slotTime(s.key);
          return (
            <Line key={s.key} title={`${s.label}の更新が終わったら`} sub={t ? `${t}ごろ · 新着の件数と注目の見出し` : "新着の件数と注目の見出し"}>
              <Toggle
                label={`${s.label}の更新の通知`}
                checked={prefs[s.key]}
                onChange={(v) => void update({ [s.key]: v })}
                disabled={disabled}
              />
            </Line>
          );
        })}
        <Line title="フォローの新着" sub="フォロー中のサイトに新着があった更新だけ · サイトごとの切り替えは「フォローするサイト」のベル">
          <Toggle label="フォローの新着の通知" checked={prefs.follow} onChange={(v) => void update({ follow: v })} disabled={disabled} />
        </Line>
        <Line title="今日のまとめ" sub="その日の更新回数・新着の件数と、未読の注目記事3件">
          <select
            value={prefs.digestTime}
            onChange={(e) => void update({ digestTime: e.target.value })}
            disabled={disabled || !prefs.digest}
            aria-label="まとめを送る時刻"
            className="rounded-lg border border-line bg-ink px-2 py-1 text-sm tabular-nums text-zinc-100 disabled:opacity-40"
          >
            {[...new Set([prefs.digestTime, ...DIGEST_TIMES])].sort().map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <Toggle label="今日のまとめの通知" checked={prefs.digest} onChange={(v) => void update({ digest: v })} disabled={disabled} />
        </Line>
      </div>

      <p className="mt-3 border-t border-line pt-3 text-[11px] leading-relaxed text-zinc-500">
        {perDay ? `この端末には1日${perDay}回まで届きます。` : "受け取る種類がすべてオフです（通知は届きません）。"}
        更新に失敗したときも、朝・昼・夜のその回をオンにしていれば知らせます。まとめは指定時刻から15分以内に届きます。
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void test()}
          disabled={busy !== null}
          className="flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/15 disabled:opacity-60"
        >
          {busy === "test" ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          テスト通知
        </button>
        <button
          type="button"
          onClick={() => void turnOff()}
          disabled={busy !== null}
          className="flex items-center gap-1.5 rounded-full px-4 py-2 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200 disabled:opacity-60"
        >
          {busy === "off" ? <Loader2 className="size-3.5 animate-spin" /> : <BellOff className="size-3.5" />}
          この端末で受け取るのをやめる
        </button>
      </div>
      {message && <Message ok={message.ok}>{message.text}</Message>}
    </div>
  );
}
