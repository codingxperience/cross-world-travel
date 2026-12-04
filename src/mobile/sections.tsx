import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Heading } from "@/ui/Heading";
import { Card } from "@/ui/Misc";
import { FLIP_RTL } from "@/ui/motion";
import { Screen, ScreenHeader } from "@/ui/Screen";

export const RowChevron = () => <ChevronRight aria-hidden className={cn("size-5 shrink-0 text-fg-subtle", FLIP_RTL)} />;

/** A titled group of rows, as used throughout Profile. */
export function SettingsGroup({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("mt-8", className)}>
      <div className="mb-2.5 flex min-h-6 items-end justify-between gap-3 px-1">
        <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{title}</h2>
        {action}
      </div>
      <Card className="divide-y divide-white/[0.06] overflow-hidden">{children}</Card>
    </section>
  );
}

export function DetailRow({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-5 px-4 py-3.5">
      <dt className="shrink-0 pt-px text-[13.5px] text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-end">
        <span className="block break-words text-[15px] font-medium">{children}</span>
        {hint && <span className="mt-0.5 block text-[12px] text-fg-subtle">{hint}</span>}
      </dd>
    </div>
  );
}

export const PAGE_WIDTH = "mx-auto w-full max-w-[46rem]";

/** Secondary Profile screen: back button, collapsing large title and a measure that stays readable on desktop. */
export function ProfilePage({
  title,
  intro,
  actions,
  children,
  footer,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Screen
      label={title}
      footer={footer}
      header={
        <ScreenHeader
          title={title}
          actions={actions}
          contentClassName={PAGE_WIDTH}
          largeTitle={
            <>
              <Heading as="h1" size="xl">
                {title}
              </Heading>
              {intro && <p className="mt-2 max-w-[34rem] text-[14.5px] leading-relaxed text-fg-muted">{intro}</p>}
            </>
          }
        />
      }
      bottomInset={64}
      className={cn(PAGE_WIDTH, "px-5")}
    >
      {children}
    </Screen>
  );
}
