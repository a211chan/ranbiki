"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Bell, BellOff, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { BottomSheet } from "./BottomSheet";
import { MoveButton, MoveNotice } from "./MoveSource";
import type { SourceMove } from "./useSourceMove";
import type { Watchlist } from "./useWatchlist";

interface Props {
  open: boolean;
  onClose: () => void;
  watchlist: Watchlist;
  /** 購読フィードへ移す */
  mover: SourceMove;
  /** 登録できたとき（呼び出し側で取得を開始する） */
  onAdded: () => void;
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function WatchlistSheet({ open, onClose, watchlist, mover, onAdded }: Props) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleNotify(id: string, notify: boolean) {
    setError(null);
    if (!(await watchlist.setNotify(id, notify))) setError("通知の設定を保存できませんでした");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await watchlist.add(url, name);
    setBusy(false);
    if (res.ok) {
      setUrl("");
      setName("");
      onAdded();
    } else {
      setError(res.error);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="フォローするサイト"
      icon={<Star className="size-5 fill-gold-200/80 text-gold-200" />}
    >
      <p className="text-sm leading-relaxed text-zinc-400">
        登録したサイトの記事は、関心度に関係なくすべて取り込み、下の「フォロー」画面で新しい順に読めます（30日分）。
        ベルを消したサイトは新着を通知しません（通知そのものは「設定」の「フォローの新着」でオンにします）。
        AIに選ばせたいサイトは「購読へ」で購読フィードに移せます。
      </p>

      <form onSubmit={onSubmit} className="mt-5 space-y-2">
        <input
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com（サイトかRSSのURL）"
          aria-label="サイトのURL"
          className="w-full rounded-lg border border-line bg-white/[0.04] px-4 py-3 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:border-gold-200/40 focus:outline-none"
        />
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="表示名（省略可）"
            aria-label="表示名"
            maxLength={60}
            className="min-w-0 flex-1 rounded-lg border border-line bg-white/[0.04] px-4 py-3 text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:border-gold-200/40 focus:outline-none"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.95 }}
            disabled={!url.trim() || busy}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-gold-400 px-5 text-sm font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {busy ? "確認中" : "登録"}
          </motion.button>
        </div>
        {busy && <p className="text-xs text-zinc-500">サイトのRSSフィードを探しています…</p>}
        <AnimatePresence>
          {error && (
            <motion.p
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 overflow-hidden text-xs leading-relaxed text-shu-200/90"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {error}
            </motion.p>
          )}
        </AnimatePresence>
      </form>

      <ul className="mt-6 space-y-2">
        <AnimatePresence initial={false}>
          {watchlist.sites.map((s) => (
            <motion.li
              key={s.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: 40 }}
              className="flex items-center gap-3 rounded-lg border border-gold-200/10 bg-gold-200/[0.04] px-4 py-3"
            >
              <Star className="size-4 shrink-0 fill-gold-200/70 text-gold-200/70" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-100">{s.name}</p>
                <p className="truncate text-xs text-zinc-500">{hostname(s.site || s.feed)}</p>
              </div>
              <MoveButton feed={s.feed} name={s.name} to="feed" mover={mover} />
              <button
                type="button"
                role="switch"
                aria-checked={s.notify !== false}
                onClick={() => void toggleNotify(s.id, s.notify === false)}
                aria-label={`${s.name} の新着を通知`}
                className={`-mr-2 rounded-full p-2 transition-colors hover:bg-white/5 ${s.notify !== false ? "text-gold-200" : "text-zinc-600"}`}
              >
                {s.notify !== false ? <Bell className="size-4" /> : <BellOff className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => void watchlist.remove(s.id)}
                aria-label={`${s.name} のフォローを外す`}
                className="rounded-full p-2 text-zinc-500 transition-colors hover:bg-white/5 hover:text-shu-300"
              >
                <Trash2 className="size-4" />
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
        {watchlist.sites.length === 0 && (
          <li className="py-6 text-center text-sm text-zinc-500">まだ登録されていません</li>
        )}
      </ul>
      <MoveNotice mover={mover} />
    </BottomSheet>
  );
}
