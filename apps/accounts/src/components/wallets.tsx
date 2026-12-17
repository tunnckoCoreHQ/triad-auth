import { LoaderCircle, WalletMinimal } from "lucide-react";
import { useState } from "react";
import { hasInjectedWallet } from "wallets/injected";
import { WALLET_FAMILIES, WALLET_LABELS, WALLET_NAMES } from "wallets/profiles";

import { remove, type Account, type SharedWallet, type Wallet } from "../auth";
import { attachWallet, shareWallet } from "../credentials";
import { disjunction, shortId } from "../utils";
import { AddressSelect } from "./address-select";
import { ConfirmDialog } from "./confirm-dialog";
import { LongId } from "./long-id";
import { Badge, Panel, Problem, Row, useAction } from "./panel";
import { Button } from "./ui/button";

type Props = Account["wallets"] & { reopen: string; refresh: () => Promise<void> };

export function Wallets({ wallets, attachable, shared, reopen, refresh }: Props) {
  const { pending, error, run } = useAction(refresh);
  const missing = WALLET_FAMILIES.filter((family) => !hasInjectedWallet(family));
  const addresses = [
    ...new Set([...wallets.map((wallet) => wallet.address), ...shared.map((app) => app.address)]),
  ];

  return (
    <Panel id="wallets" icon={<WalletMinimal />} title="Wallets" count={wallets.length}>
      <p className="text-muted text-sm">
        Attached wallets sign in to this account. Each wallet can belong to one account only.
      </p>
      {wallets.length ? (
        <ul className="grid gap-4">
          {wallets.map((wallet) => (
            <WalletRow key={wallet.id} wallet={wallet} reopen={reopen} refresh={refresh} />
          ))}
        </ul>
      ) : (
        <p className="text-muted">No wallet is attached to this account.</p>
      )}
      <Problem error={error} returnTo="/#wallets" />
      {attachable ? (
        <div className="border-rule grid gap-3 border-t pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {WALLET_FAMILIES.map((family) => (
              <Button
                key={family}
                variant="outline"
                disabled={Boolean(pending) || missing.includes(family)}
                data-agent-confirm={`Adds this browser's ${WALLET_NAMES[family]} wallet to this Triad account`}
                onClick={() => run(family, () => attachWallet(family))}
              >
                {pending === family && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                {pending === family
                  ? "Waiting for wallet"
                  : `Attach ${WALLET_NAMES[family]} wallet`}
              </Button>
            ))}
          </div>
          {missing.length > 0 && (
            <p className="text-muted text-sm">
              No {disjunction.format(missing.map((family) => WALLET_NAMES[family]))} wallet found in
              this browser. Install one and reload to attach it.
            </p>
          )}
        </div>
      ) : (
        <p className="text-muted text-sm">
          This account signs in with a wallet or key, so it cannot attach other wallets.
        </p>
      )}
      {addresses.length > 1 && shared.length > 0 && (
        <div className="border-rule grid gap-4 border-t pt-4">
          <div className="grid gap-1">
            <h3 className="font-semibold">Wallet each app sees</h3>
            <p className="text-muted text-sm">
              Apps with wallet access see one address. Choose which one.
            </p>
          </div>
          <ul className="grid gap-4">
            {shared.map((app) => (
              <SharedRow key={app.app} app={app} addresses={addresses} refresh={refresh} />
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function WalletRow({
  wallet,
  reopen,
  refresh,
}: {
  wallet: Wallet;
  reopen: string;
  refresh: () => Promise<void>;
}) {
  const id = `remove-wallet-${wallet.id}`;

  return (
    <Row>
      <div className="grid min-w-0 gap-1">
        <Badge>{WALLET_LABELS[wallet.family]}</Badge>
        <LongId value={wallet.address} label="wallet address" />
      </div>
      {wallet.removable && (
        <ConfirmDialog
          id={id}
          open={reopen === id}
          variant="destructive"
          trigger="Remove"
          label={`Remove wallet ${wallet.address}`}
          title="Remove this wallet?"
          description={`${shortId(wallet.address)} can no longer sign in to this account.`}
          confirm={`Removes the wallet ${wallet.address} from this Triad account`}
          action="Remove wallet"
          pending="Removing wallet"
          onConfirm={async () => {
            await remove("wallets", wallet.id);
            await refresh();
          }}
        />
      )}
    </Row>
  );
}

function SharedRow({
  app,
  addresses,
  refresh,
}: {
  app: SharedWallet;
  addresses: string[];
  refresh: () => Promise<void>;
}) {
  const { pending, error, run } = useAction(refresh);
  const [address, setAddress] = useState(app.address);

  return (
    <li className="grid min-w-0 gap-2 sm:grid-cols-[1fr_minmax(0,22rem)] sm:items-center">
      <span className="font-semibold">{app.name}</span>
      <AddressSelect
        label={`Wallet ${app.name} sees`}
        confirm={`Changes which wallet address ${app.name} sees`}
        addresses={addresses}
        value={address}
        pending={Boolean(pending)}
        onChange={(next) => {
          setAddress(next);
          void run("share", async () => {
            try {
              await shareWallet(app.app, next);
            } catch (cause) {
              setAddress(app.address);
              throw cause;
            }
          });
        }}
      />
      <Problem error={error} returnTo="/#wallets" className="sm:col-span-2" />
    </li>
  );
}
