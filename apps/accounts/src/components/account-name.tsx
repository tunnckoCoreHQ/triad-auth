import { isWalletProvider } from "identity/sources";

import { sourceName, type DeviceSession } from "../device-sessions";
import { LongId } from "./long-id";

// People know an account by its email or handle. An address, a key or the account ID stands in for it.
export function AccountName({ session }: { session: DeviceSession }) {
  const { label, provider, accountSub } = session;
  const isId = !label || isWalletProvider(provider) || provider === "key";

  return (
    <div className="grid min-w-0 gap-0.5">
      {isId ? (
        <LongId value={label ?? accountSub} label={label ? "account name" : "account ID"} />
      ) : (
        <span className="font-semibold [overflow-wrap:anywhere]">{label}</span>
      )}
      <span className="text-muted text-sm">{sourceName(provider)}</span>
    </div>
  );
}
