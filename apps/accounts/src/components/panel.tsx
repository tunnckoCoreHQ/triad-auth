import { useState, type ReactNode } from "react";

import { ReauthenticateError, signIn } from "../auth";
import { Button } from "./ui/button";

export function Panel({
  id,
  icon,
  title,
  count,
  children,
}: {
  id?: string;
  icon: ReactNode;
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="border-rule bg-surface grid min-w-0 scroll-mt-6 gap-5 border p-4 sm:p-6"
    >
      <h2 className="[&>svg]:text-signal flex items-center gap-3 text-lg font-bold">
        {icon} {title}
        {count !== undefined && (
          <span className="text-muted ml-auto font-mono text-xs">{count}</span>
        )}
      </h2>
      {children}
    </section>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return (
    <li className="border-rule flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
      {children}
    </li>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="text-signal font-mono text-[0.7rem] tracking-widest uppercase">
      {children}
    </span>
  );
}

export function useAction(refresh: () => Promise<void>) {
  const [pending, setPending] = useState("");
  const [error, setError] = useState<unknown>();

  async function run(key: string, work: () => Promise<unknown>) {
    setPending(key);
    setError(undefined);
    try {
      await work();
      await refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      setPending("");
    }
  }

  return { pending, error, run };
}

export function Problem({
  error,
  returnTo,
  className = "",
}: {
  error: unknown;
  returnTo: string;
  className?: string;
}) {
  if (!(error instanceof Error)) {
    return null;
  }

  return (
    <div
      role="alert"
      className={`border-danger grid gap-3 border-l-2 pl-3 sm:flex sm:items-center sm:justify-between ${className}`}
    >
      <p className="text-danger text-sm">{error.message}</p>
      {error instanceof ReauthenticateError && (
        <Button variant="outline" onClick={() => signIn("login", returnTo)}>
          Sign in again
        </Button>
      )}
    </div>
  );
}
