import { LoaderCircle } from "lucide-react";

import { passkeyName, type Passkey } from "../account";
import { enablePasskeyWallet } from "../credentials";
import type { useAction } from "./panel";
import { Button } from "./ui/button";

export function EnableWallet({
  passkey,
  action,
}: {
  passkey: Passkey;
  action: ReturnType<typeof useAction>;
}) {
  const name = passkeyName(passkey);

  return (
    <Button
      variant="outline"
      disabled={Boolean(action.pending)}
      aria-label={`Enable wallet on ${name}`}
      data-agent-confirm={`Creates a wallet from the passkey ${name}`}
      onClick={() => action.run(`wallet-${passkey.id}`, () => enablePasskeyWallet(passkey.id))}
    >
      {action.pending === `wallet-${passkey.id}` && (
        <LoaderCircle className="animate-spin" aria-hidden="true" />
      )}
      Enable wallet
    </Button>
  );
}
