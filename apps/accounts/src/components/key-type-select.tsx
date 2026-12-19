import { KEY_TYPES } from "../passkey-keys";
import { OptionSelect } from "./option-select";

export function KeyTypeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (keyType: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <span className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">Key type</span>
      <OptionSelect label="Key type" options={KEY_TYPES} value={value} onChange={onChange} />
    </div>
  );
}
