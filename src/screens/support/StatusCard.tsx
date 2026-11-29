import type { ReactNode } from "react";

export function StatusCard({ icon, title, reference, progress, action, onOpen, className = "" }: {
  icon?: ReactNode;
  title: string;
  reference: string;
  progress: ReactNode;
  action: string;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <div className={`mt-2.5 max-w-full rounded-2xl border border-white/10 bg-ink-850/80 p-3 ${className}`}>
      <div className="flex items-center gap-2.5">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold" dir="auto">{title}</p>
          <p className="text-[11.5px] text-fg-subtle" dir="ltr">{reference}</p>
        </div>
      </div>
      <div className="mt-3">{progress}</div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-3 h-9 w-full rounded-xl bg-white/[0.08] text-[13px] font-semibold text-orange-200 transition-colors hover:bg-white/[0.12]"
      >
        {action}
      </button>
    </div>
  );
}
