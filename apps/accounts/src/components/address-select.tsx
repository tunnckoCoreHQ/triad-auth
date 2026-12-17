import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";

import { shortId } from "../utils";

export function AddressSelect({
  label,
  confirm,
  addresses,
  value,
  pending = false,
  onChange,
}: {
  label: string;
  confirm: string;
  addresses: string[];
  value: string;
  pending?: boolean;
  onChange: (address: string) => void;
}) {
  return (
    <div className="relative min-w-0" data-agent-confirm={confirm}>
      <Select
        value={value}
        disabled={pending}
        onValueChange={(next) => {
          if (next && next !== value) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger
          aria-label={label}
          className="border-rule bg-ink hover:border-paper flex min-h-11 w-full min-w-0 items-center justify-between gap-2 border px-3 text-left font-mono text-sm"
        >
          <SelectValue className="truncate">{shortId(value)}</SelectValue>
          {pending ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          )}
        </SelectTrigger>
        <SelectContent className="border-rule bg-surface text-paper w-(--anchor-width) border p-1">
          {addresses.map((option) => (
            <SelectItem
              key={option}
              value={option}
              className="data-highlighted:bg-ink flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 font-mono text-sm"
            >
              <span title={option}>{shortId(option)}</span>
              <SelectItemIndicator>
                <Check className="text-signal size-4" aria-hidden="true" />
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
