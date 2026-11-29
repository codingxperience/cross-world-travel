import type { ReactNode } from "react";

export function StatusCard({ icon, title, reference, progress, action, onOpen }: {
  icon?: ReactNode;
  title: string;
  reference: string;
  progress: ReactNode;
  action: string;
  onOpen: () => void;
}) {
  return (
    <div className="mt-2.5 w-[260px] max-w-full rounded-2xl border border-white/10 bg-ink-850/80 p-3">
      <div className="flex items-center gap-2.5">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold leading-snug" dir="auto">{title}</p>
          <p className="mt-0.5 text-[11.5px] tabular-nums text-fg-subtle"><bdi>{reference}</bdi></p>
        </div>
      </div>
      <div className="mt-3">{progress}</div>
      <button
        type="button"
        onClick={onOpen}
        className="mt-3 min-h-10 w-full rounded-xl bg-white/[0.08] px-3 text-[13px] font-semibold text-orange-200 transition-colors hover:bg-white/[0.12]"
      >
        {action}
      </button>
    </div>
  );
}
