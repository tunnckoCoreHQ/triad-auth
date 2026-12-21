import { LoaderCircle } from "lucide-react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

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
        icon={pending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : undefined}
      >
        <SelectValue>{name(options.find((option) => option.value === value))}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <span className="grid py-1">
              <span className="font-mono" title={option.value}>
                {name(option)}
              </span>
              {option.hint && <span className="text-muted text-xs">{option.hint}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
