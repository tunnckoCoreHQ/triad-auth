import { sourceName, type DeviceSession } from "../device-sessions";
import { shortId } from "../utils";

export function AccountName({ session }: { session: DeviceSession }) {
  const name = session.label ?? session.accountSub;

  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2" title={session.accountSub}>
      <span className="font-semibold [overflow-wrap:anywhere]">{shortId(name)}</span>
      <span className="text-muted text-sm">{sourceName(session.provider)}</span>
    </span>
  );
}
