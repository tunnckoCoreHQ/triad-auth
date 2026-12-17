import { LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";

export function Screen({
  eyebrow,
  title,
  accent,
  lede,
  children,
}: {
  eyebrow: string;
  title: string;
  accent: string;
  lede?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-2xl content-start gap-6 [overflow-wrap:anywhere]">
      <div className="grid gap-3">
        <p className="text-muted font-mono text-xs tracking-widest uppercase">{eyebrow}</p>
        <h1 className="text-[clamp(2.5rem,11vw,4.5rem)] leading-[0.9] font-black tracking-tighter uppercase">
          {title} <span className="text-signal">{accent}</span>
        </h1>
        {lede && (
          <p className="text-muted max-w-[60ch]" aria-live="polite">
            {lede}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-muted flex items-center gap-3">
      <LoaderCircle className="text-signal size-5 animate-spin" aria-hidden="true" /> {children}
    </p>
  );
}

export function Failure({ error, children }: { error: unknown; children?: ReactNode }) {
  if (!error) {
    return null;
  }

  return (
    <div role="alert" className="border-danger grid gap-3 border-l-2 pl-3">
      <p className="text-danger text-sm">
        {error instanceof Error ? error.message : "Something went wrong. Try again."}
      </p>
      {children && <div className="flex flex-col gap-3 sm:flex-row">{children}</div>}
    </div>
  );
}

// A successful step leaves the page, so the controls stay disabled until the next document loads.
export function useStep() {
  const [pending, setPending] = useState("");
  const [error, setError] = useState<unknown>();

  async function run(key: string, work: () => Promise<void>) {
    setPending(key);
    setError(undefined);
    try {
      await work();
    } catch (cause) {
      setError(cause);
      setPending("");
    }
  }

  return { pending, error, run };
}
