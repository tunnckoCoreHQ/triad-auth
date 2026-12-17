import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { KeyRound, LoaderCircle } from "lucide-react";
import { useState } from "react";

import { remove, type Passkey } from "../auth";
import { attachPasskey, enablePasskeyWallet } from "../credentials";
import { formatDate } from "../utils";
import { ConfirmDialog } from "./confirm-dialog";
import { Badge, Panel, Problem, Row, useAction } from "./panel";
import { Button } from "./ui/button";

type Props = {
  passkeys: Passkey[];
  attachable: boolean;
  reopen: string;
  refresh: () => Promise<void>;
};

export function Passkeys({ passkeys, attachable, reopen, refresh }: Props) {
  const supported = browserSupportsWebAuthn();
  const { pending, error, run } = useAction(refresh);
  const [name, setName] = useState("");

  return (
    <Panel id="passkeys" icon={<KeyRound />} title="Passkeys" count={passkeys.length}>
      <p className="text-muted text-sm">
        Passkeys sign in to this account. A passkey with PRF support can also hold a wallet. Its
        keys are derived in this browser and never sent to Triad.
      </p>
      {passkeys.length ? (
        <ul className="grid gap-4">
          {passkeys.map((passkey) => (
            <PasskeyRow
              key={passkey.id}
              passkey={passkey}
              supported={supported}
              pending={pending}
              reopen={reopen}
              refresh={refresh}
              onEnableWallet={() =>
                run(`wallet-${passkey.id}`, () => enablePasskeyWallet(passkey.id))
              }
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted">No passkey is attached to this account.</p>
      )}
      <Problem error={error} returnTo="/#passkeys" />
      {!attachable && (
        <p className="text-muted text-sm">
          This account signs in with a wallet or key, so it cannot attach passkeys.
        </p>
      )}
      {attachable && !supported && (
        <p className="text-muted text-sm">
          This browser cannot create passkeys. Open Accounts in a browser with passkey support to
          attach one.
        </p>
      )}
      {attachable && supported && (
        <form
          className="border-rule grid gap-3 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void run("attach", async () => {
              await attachPasskey(name.trim());
              setName("");
            });
          }}
        >
          <Field className="grid gap-2">
            <FieldLabel className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">
              Passkey name
            </FieldLabel>
            <Input
              value={name}
              onValueChange={setName}
              required
              maxLength={64}
              autoComplete="off"
              placeholder="Phone, security key, laptop"
              className="border-rule bg-ink placeholder:text-muted/60 focus-visible:border-paper min-h-11 border px-3"
            />
          </Field>
          <Button
            type="submit"
            disabled={Boolean(pending)}
            data-agent-confirm="Adds a passkey that can sign in to this Triad account"
          >
            {pending === "attach" && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {pending === "attach" ? "Creating passkey" : "Attach passkey"}
          </Button>
        </form>
      )}
    </Panel>
  );
}

function PasskeyRow({
  passkey,
  supported,
  pending,
  reopen,
  refresh,
  onEnableWallet,
}: {
  passkey: Passkey;
  supported: boolean;
  pending: string;
  reopen: string;
  refresh: () => Promise<void>;
  onEnableWallet: () => Promise<void>;
}) {
  const name = passkey.name?.trim() || "Unnamed passkey";
  const id = `remove-passkey-${passkey.id}`;
  const enabling = pending === `wallet-${passkey.id}`;
  const canEnableWallet = supported && !passkey.walletCapable;

  return (
    <Row>
      <div className="grid gap-1">
        <div className="flex gap-3">
          <Badge>{passkey.role === "identity" ? "Identity" : "Attached"}</Badge>
          {passkey.walletCapable && <Badge>Wallet</Badge>}
        </div>
        <h3 className="font-semibold">{name}</h3>
        <p className="text-muted text-sm">
          {passkey.backedUp ? "Synced" : "This device only"} · Added {formatDate(passkey.createdAt)}
        </p>
      </div>
      {(canEnableWallet || passkey.removable) && (
        <div className="flex flex-col gap-3 sm:flex-row">
          {canEnableWallet && (
            <Button
              variant="outline"
              disabled={Boolean(pending)}
              aria-label={`Enable wallet on ${name}`}
              data-agent-confirm={`Creates a wallet from the passkey ${name}`}
              onClick={onEnableWallet}
            >
              {enabling && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {enabling ? "Enabling wallet" : "Enable wallet"}
            </Button>
          )}
          {passkey.removable && (
            <ConfirmDialog
              id={id}
              open={reopen === id}
              variant="destructive"
              trigger="Remove"
              label={`Remove passkey ${name}`}
              title={`Remove ${name}?`}
              description="This passkey can no longer sign in to this account."
              confirm={`Removes the passkey ${name} from this Triad account`}
              action="Remove passkey"
              pending="Removing passkey"
              onConfirm={async () => {
                await remove("passkeys", passkey.id);
                await refresh();
              }}
            />
          )}
        </div>
      )}
    </Row>
  );
}
