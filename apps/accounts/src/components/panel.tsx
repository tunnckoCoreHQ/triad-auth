import { useState, type ReactNode } from "react";

import { ReauthenticateError } from "../account";
import { signIn } from "../auth";
import { Button } from "./ui/button";

export function Panel({
  icon,
  title,
  count,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-rule bg-surface grid min-w-0 gap-5 border p-4 sm:p-6">
      <h2 className="[&>svg]:text-signal flex items-center gap-3 text-lg font-bold">
        {icon} {title}
        {count !== undefined && (
          <span className="text-muted ml-auto font-mono text-xs">{count}</span>
        )}
        {action && <span className="ml-auto">{action}</span>}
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

export function Problem({ error }: { error: unknown }) {
  if (!(error instanceof Error)) {
    return null;
  }

  return (
    <div
      role="alert"
      className="border-danger grid gap-3 border-l-2 pl-3 sm:flex sm:items-center sm:justify-between"
    >
      <p className="text-danger text-sm">{error.message}</p>
      {error instanceof ReauthenticateError && (
        <Button
          variant="outline"
          onClick={() => signIn("login", location.pathname + location.search)}
        >
          Sign in again
        </Button>
      )}
    </div>
  );
}
