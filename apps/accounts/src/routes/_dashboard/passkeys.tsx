import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { createFileRoute } from "@tanstack/react-router";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";

import { remove, type Passkey } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { PageTitle } from "../../components/page-title";
import { Badge, Panel, Problem, useAction } from "../../components/panel";
import { Button } from "../../components/ui/button";
import { attachPasskey, enablePasskeyWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { formatDay } from "../../utils";

export const Route = createFileRoute("/_dashboard/passkeys")({ component: Passkeys });

function Passkeys() {
  const { account, refresh } = useDashboard();
  const { passkeys, attachable } = account.passkeys;
  const supported = browserSupportsWebAuthn();
  const { pending, error, run } = useAction(refresh);

  return (
    <>
      <PageTitle title="Passkeys">
        Passkeys sign in to this account. One with PRF support can also hold a wallet. Its keys are
        derived in this browser and never sent to Triad.
      </PageTitle>
      <Problem error={error} />
      {passkeys.length ? (
        <ul className="grid gap-4 xl:grid-cols-2">
          {passkeys.map((passkey) => (
            <PasskeyCard
              key={passkey.id}
              passkey={passkey}
              supported={supported}
              pending={pending}
              onEnableWallet={() =>
                run(`wallet-${passkey.id}`, () => enablePasskeyWallet(passkey.id))
              }
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted">No passkey is attached to this account.</p>
      )}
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
        <AttachPasskey
          pending={pending}
          attach={(name) => run("attach", () => attachPasskey(name))}
        />
      )}
    </>
  );
}

function AttachPasskey({
  pending,
  attach,
}: {
  pending: string;
  attach: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");

  return (
    <Panel icon={<Plus />} title="Attach a passkey">
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void attach(name.trim()).then(() => setName(""));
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
          Attach passkey
        </Button>
      </form>
    </Panel>
  );
}

function PasskeyCard({
  passkey,
  supported,
  pending,
  onEnableWallet,
}: {
  passkey: Passkey;
  supported: boolean;
  pending: string;
  onEnableWallet: () => Promise<void>;
}) {
  const { refresh } = useDashboard();
  const name = passkey.name?.trim() || "Unnamed passkey";
  const canEnableWallet = supported && !passkey.walletCapable;

  return (
    <li className="border-rule bg-surface flex flex-col justify-between gap-5 border p-4 sm:p-6">
      <div className="grid gap-1">
        <div className="flex gap-3">
          <Badge>{passkey.role === "identity" ? "Identity" : "Attached"}</Badge>
          {passkey.walletCapable && <Badge>Wallet</Badge>}
        </div>
        <h2 className="text-lg font-semibold">{name}</h2>
        <p className="text-muted text-sm">
          {passkey.backedUp ? "Synced" : "This device only"} · Added {formatDay(passkey.createdAt)}
        </p>
      </div>
      {(canEnableWallet || passkey.removable) && (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {canEnableWallet && (
            <Button
              variant="outline"
              disabled={Boolean(pending)}
              aria-label={`Enable wallet on ${name}`}
              data-agent-confirm={`Creates a wallet from the passkey ${name}`}
              onClick={onEnableWallet}
            >
              {pending === `wallet-${passkey.id}` && (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              )}
              Enable wallet
            </Button>
          )}
          {passkey.removable && (
            <ConfirmDialog
              id={`remove-passkey-${passkey.id}`}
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
    </li>
  );
}
