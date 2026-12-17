import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown, LoaderCircle, WalletMinimal } from "lucide-react";
import { useState } from "react";
import { hasInjectedWallet } from "wallets/injected";
import { WALLET_FAMILIES, WALLET_LABELS, WALLET_NAMES } from "wallets/profiles";

import { remove, type Account, type SharedWallet, type Wallet } from "../auth";
import { attachWallet, shareWallet } from "../credentials";
import { ConfirmDialog } from "./confirm-dialog";
import { Badge, Panel, Problem, Row, useAction } from "./panel";
import { Button } from "./ui/button";

type Props = Account["wallets"] & { reopen: string; refresh: () => Promise<void> };

const disjunction = new Intl.ListFormat("en", { type: "disjunction" });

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
        <code className="font-mono text-sm">{wallet.address}</code>
      </div>
      {wallet.removable && (
        <ConfirmDialog
          id={id}
          open={reopen === id}
          variant="destructive"
          trigger="Remove"
          label={`Remove wallet ${wallet.address}`}
          title="Remove this wallet?"
          description={`${wallet.address} can no longer sign in to this account.`}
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
      <div
        className="relative min-w-0"
        data-agent-confirm={`Changes which wallet address ${app.name} sees`}
      >
        <Select
          value={address}
          disabled={Boolean(pending)}
          onValueChange={(next) => {
            if (!next || next === address) {
              return;
            }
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
        >
          <SelectTrigger
            aria-label={`Wallet ${app.name} sees`}
            className="border-rule bg-ink hover:border-paper flex min-h-11 w-full min-w-0 items-center justify-between gap-2 border px-3 text-left font-mono text-sm"
          >
            <SelectValue className="truncate" />
            {pending ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            )}
          </SelectTrigger>
          <SelectContent className="border-rule bg-surface text-paper w-(--anchor-width) border p-1">
            {addresses.map((option) => (
              <SelectItem
                key={option}
                value={option}
                className="data-highlighted:bg-ink flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 font-mono text-sm"
              >
                <span className="truncate">{option}</span>
                <SelectItemIndicator>
                  <Check className="text-signal size-4" aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Problem error={error} returnTo="/#wallets" className="sm:col-span-2" />
    </li>
  );
}
