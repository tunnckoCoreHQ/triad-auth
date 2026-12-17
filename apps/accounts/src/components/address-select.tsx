import { shortId } from "../utils";
import { OptionSelect } from "./option-select";

export function AddressSelect({
  label,
  confirm,
  addresses,
  value,
  pending,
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
      <OptionSelect
        label={label}
        options={addresses.map((address) => ({ value: address, label: shortId(address) }))}
        value={value}
        pending={pending}
        onChange={onChange}
      />
    </div>
  );
}
