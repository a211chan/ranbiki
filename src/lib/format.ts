export function relativeTime(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  // メンテナンス予告など、公開日時が未来の記事は日付で示す
  if (t - now > 60_000) {
    return `${new Date(t).toLocaleDateString("ja-JP", { month: "short", day: "numeric" })}（予定）`;
  }
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "たった今";
  if (min < 60) return `${min}分前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}時間前`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}日前`;
  return new Date(t).toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
}
