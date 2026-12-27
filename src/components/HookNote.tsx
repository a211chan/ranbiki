/** 読む前の注目ポイント（hook）。琥珀の細い枠で囲む */
export function HookNote({ children, className = "" }: { children: string; className?: string }) {
  return (
    <p className={`rounded-md border border-gold-500/50 bg-gold-300/[0.08] px-3 py-2 text-sm leading-relaxed text-gold-100 ${className}`}>
      <span className="font-semibold text-gold-300">注目: </span>
      {children}
    </p>
  );
}
