import { createFileRoute } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { exchange } from "../auth";
import { Button } from "../components/ui/button";

export const Route = createFileRoute("/callback")({ component: Callback });

function Callback() {
  const started = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    exchange().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Start again.");
    });
  }, []);

  if (!error) {
    return (
      <p
        role="status"
        className="text-muted flex items-center gap-3 self-center justify-self-center"
      >
        <LoaderCircle className="text-signal size-5 animate-spin" aria-hidden="true" /> Completing
        sign-in…
      </p>
    );
  }

  return (
    <section className="border-rule bg-surface grid max-w-md gap-5 self-center justify-self-center border p-6">
      <h1 className="text-2xl font-black uppercase">Sign-in failed</h1>
      <p role="alert" className="text-muted">
        {error}
      </p>
      <Button asChild>
        <a href="/">Return to Accounts</a>
      </Button>
    </section>
  );
}
