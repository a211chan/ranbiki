import { rgba, type CategoryMeta } from "@/lib/categories";

/** カテゴリの札。地と文字は琥珀でそろえ、カテゴリの色はアイコンだけに残して見分ける */
export function CategoryPill({ meta, className = "" }: { meta: CategoryMeta; className?: string }) {
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-1 rounded-full border border-gold-500/40 bg-gold-300/10 px-2 py-0.5 text-[11px] font-medium text-gold-200 ${className}`}
    >
      <Icon aria-hidden className="size-3 shrink-0" style={{ color: rgba(meta.rgb, 1) }} />
      <span className="truncate">{meta.label}</span>
    </span>
  );
}
