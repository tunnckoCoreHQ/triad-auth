import type { ReactNode } from "react";

export function PageTitle({
  title,
  isName = false,
  children,
}: {
  title: string;
  // A name that a person chose keeps its own letters.
  isName?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <h1
        className={`text-4xl leading-none font-black tracking-tight sm:text-5xl ${isName ? "" : "uppercase"}`}
      >
        {title}
      </h1>
      <p className="text-muted max-w-[60ch]">{children}</p>
    </div>
  );
}
