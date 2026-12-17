import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { KeyRound, LoaderCircle, WalletMinimal } from "lucide-react";
import { useState } from "react";

import { passkeyKeyType, passkeyName, remove, type Passkey } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { EnableWallet } from "../../components/enable-wallet";
import { KeyTypeSelect } from "../../components/key-type-select";
import { PageTitle } from "../../components/page-title";
import { Badge, Problem, useAction } from "../../components/panel";
import { Row, ROW_LINK, Rows, SectionTitle } from "../../components/rows";
import { Button } from "../../components/ui/button";
import { attachPasskey } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { AUTOMATIC } from "../../passkey-keys";
import { formatDay } from "../../utils";

export const Route = createFileRoute("/_dashboard/passkeys")({ component: Passkeys });

function Passkeys() {
  const { account, refresh } = useDashboard();
  const { passkeys, attachable } = account.passkeys;
  const supported = browserSupportsWebAuthn();
  const action = useAction(refresh);

  return (
    <>
      <PageTitle title="Passkeys">
        Passkeys sign in to this account. A passkey can also hold a wallet.
      </PageTitle>
      <section className="grid gap-3">
        <Problem error={action.error} />
        {passkeys.length ? (
          <Rows>
            {passkeys.map((passkey) => (
              <PasskeyRow
                key={passkey.id}
                passkey={passkey}
                supported={supported}
                action={action}
              />
            ))}
          </Rows>
        ) : (
          <p className="text-muted">No passkey is attached to this account.</p>
        )}
      </section>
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
      {attachable && supported && <AttachPasskey action={action} />}
    </>
  );
}

function AttachPasskey({ action }: { action: ReturnType<typeof useAction> }) {
  const [name, setName] = useState("");
  const [keyType, setKeyType] = useState(AUTOMATIC);

  return (
    <section className="grid gap-3">
      <SectionTitle title="Attach a passkey" />
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_11rem_auto] sm:items-end sm:justify-start"
        onSubmit={(event) => {
          event.preventDefault();
          void action
            .run("attach", () => attachPasskey(name.trim(), keyType))
            .then(() => setName(""));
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
        <KeyTypeSelect value={keyType} onChange={setKeyType} />
        <Button
          type="submit"
          disabled={Boolean(action.pending)}
          data-agent-confirm="Adds a passkey that can sign in to this Triad account"
        >
          {action.pending === "attach" && (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          )}
          Attach passkey
        </Button>
      </form>
    </section>
  );
}

function PasskeyRow({
  passkey,
  supported,
  action,
}: {
  passkey: Passkey;
  supported: boolean;
  action: ReturnType<typeof useAction>;
}) {
  const { refresh } = useDashboard();
  const name = passkeyName(passkey);

  return (
    <Row
      icon={<KeyRound />}
      title={
        passkey.walletCapable ? (
          <Control
            render={<Link to="/wallets/$passkey" params={{ passkey: passkey.id }} />}
            className={ROW_LINK}
          >
            {name}
          </Control>
        ) : (
          name
        )
      }
      badge={passkey.role === "identity" && <Badge>This account</Badge>}
      detail={`${passkeyKeyType(passkey)} · Added ${formatDay(passkey.createdAt)}${passkey.backedUp ? "" : " · Not backed up"}`}
    >
      {passkey.walletCapable && (
        <Button
          variant="outline"
          aria-label={`Open the wallet of ${name}`}
          render={<Link to="/wallets/$passkey" params={{ passkey: passkey.id }} />}
        >
          <WalletMinimal /> Wallet
        </Button>
      )}
      {supported && !passkey.walletCapable && <EnableWallet passkey={passkey} action={action} />}
      {passkey.removable && (
        <ConfirmDialog
          id={`remove-passkey-${passkey.id}`}
          variant="destructive"
          trigger="Remove"
          label={`Remove passkey ${name}`}
          title={`Remove ${name}?`}
          description={
            passkey.walletCapable
              ? "This passkey can no longer sign in to this account, and its wallets can no longer be opened here."
              : "This passkey can no longer sign in to this account."
          }
          confirm={`Removes the passkey ${name} from this Triad account`}
          action="Remove passkey"
          pending="Removing passkey"
          onConfirm={async () => {
            await remove("passkeys", passkey.id);
            await refresh();
          }}
        />
      )}
    </Row>
  );
}
