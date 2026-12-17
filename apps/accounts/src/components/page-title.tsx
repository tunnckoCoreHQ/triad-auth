import type { ReactNode } from "react";

export function PageTitle({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <h1 className="text-4xl leading-none font-black tracking-tight uppercase sm:text-5xl">
        {title}
      </h1>
      <p className="text-muted max-w-[60ch]">{children}</p>
    </div>
  );
}
