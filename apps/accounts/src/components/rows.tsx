import type { ReactNode } from "react";

export function Rows({ children }: { children: ReactNode }) {
  return <ul className="border-rule bg-surface divide-rule min-w-0 divide-y border">{children}</ul>;
}

// One thing per row: what it is on the left, what you can do with it on the right.
export function Row({
  icon,
  title,
  detail,
  badge,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-4 p-4 sm:min-h-20 sm:flex-row sm:items-center sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span className="text-signal shrink-0 [&>svg]:size-5" aria-hidden="true">
          {icon}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3">
            <span className="font-semibold">{title}</span>
            {badge}
          </div>
          {detail && <span className="text-muted text-sm">{detail}</span>}
        </div>
      </div>
      {children && <div className="flex shrink-0 flex-col gap-3 sm:flex-row">{children}</div>}
    </li>
  );
}

export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </div>
  );
}
