import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { shortId } from "../utils";

export function LongId({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const short = shortId(value);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);

    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <code title={value} className="min-w-0 font-mono text-sm [overflow-wrap:anywhere]">
        {short}
      </code>
      <button
        type="button"
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
        className="text-muted hover:text-signal -my-3 grid size-11 shrink-0 cursor-pointer place-items-center"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => setCopied(true));
        }}
      >
        {copied ? (
          <Check className="text-signal size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
      </button>
    </span>
  );
}
