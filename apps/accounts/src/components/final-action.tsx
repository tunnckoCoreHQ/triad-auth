import type { ReactNode } from "react";

// The last thing on a page: what its one button ends or removes, under a rule.
export function FinalAction({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <section className="border-rule grid gap-4 border-t pt-8 sm:flex sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h2 className="font-bold">{title}</h2>
        <p className="text-muted max-w-[60ch] text-sm">{detail}</p>
      </div>
      {children}
    </section>
  );
}
