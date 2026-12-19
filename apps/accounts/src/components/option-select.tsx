import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";

type Option = { value: string; label?: string; hint?: string };

export function OptionSelect({
  label,
  options,
  value,
  pending = false,
  onChange,
}: {
  label: string;
  options: Option[];
  value: string;
  pending?: boolean;
  onChange: (value: string) => void;
}) {
  const name = (option?: Option) => option?.label ?? option?.value ?? value;

  return (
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
        <SelectValue className="truncate">
          {name(options.find((option) => option.value === value))}
        </SelectValue>
        {pending ? (
          <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
        )}
      </SelectTrigger>
      <SelectContent className="border-rule bg-surface text-paper w-max min-w-(--anchor-width) border p-1">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="data-highlighted:bg-ink flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3 text-sm"
          >
            <span className="grid py-1">
              <span className="font-mono" title={option.value}>
                {name(option)}
              </span>
              {option.hint && <span className="text-muted text-xs">{option.hint}</span>}
            </span>
            <SelectItemIndicator>
              <Check className="text-signal size-4" aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
