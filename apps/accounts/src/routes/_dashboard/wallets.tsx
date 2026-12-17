import { createFileRoute, Link } from "@tanstack/react-router";
import { LoaderCircle, Plus } from "lucide-react";
import { hasInjectedWallet } from "wallets/injected";
import { WALLET_FAMILIES, WALLET_LABELS, WALLET_NAMES } from "wallets/profiles";

import { remove, type Wallet } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Badge, Panel, Problem, useAction } from "../../components/panel";
import { Button } from "../../components/ui/button";
import { attachWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { disjunction, shortId } from "../../utils";

export const Route = createFileRoute("/_dashboard/wallets")({ component: Wallets });

function Wallets() {
  const { account } = useDashboard();
  const { wallets, attachable, shared } = account.wallets;

  return (
    <>
      <PageTitle title="Wallets">
        Attached wallets sign in to this account. Each wallet can belong to one account only.
      </PageTitle>
      {wallets.length ? (
        <ul className="grid gap-4 xl:grid-cols-2">
          {wallets.map((wallet) => (
            <WalletCard key={wallet.id} wallet={wallet} />
          ))}
        </ul>
      ) : (
        <p className="text-muted">No wallet is attached to this account.</p>
      )}
      {shared.length > 0 && wallets.length > 1 && (
        <p className="text-muted text-sm">
          An app sees one of your wallets. Choose which one in{" "}
          <Link to="/apps" className="text-paper underline underline-offset-4">
            Apps
          </Link>
          .
        </p>
      )}
      {attachable ? (
        <AttachWallet />
      ) : (
        <p className="text-muted text-sm">
          This account signs in with a wallet or key, so it cannot attach other wallets.
        </p>
      )}
    </>
  );
}

function AttachWallet() {
  const { refresh } = useDashboard();
  const { pending, error, run } = useAction(refresh);
  const missing = WALLET_FAMILIES.filter((family) => !hasInjectedWallet(family));

  return (
    <Panel icon={<Plus />} title="Attach a wallet">
      <div className="grid gap-3 sm:grid-cols-3">
        {WALLET_FAMILIES.map((family) => (
          <Button
            key={family}
            variant="outline"
            disabled={Boolean(pending) || missing.includes(family)}
            aria-label={`Attach ${WALLET_NAMES[family]} wallet`}
            data-agent-confirm={`Adds this browser's ${WALLET_NAMES[family]} wallet to this Triad account`}
            onClick={() => run(family, () => attachWallet(family))}
          >
            {pending === family && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {WALLET_NAMES[family]}
          </Button>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="text-muted text-sm">
          No {disjunction.format(missing.map((family) => WALLET_NAMES[family]))} wallet found in
          this browser. Install one and reload to attach it.
        </p>
      )}
      <Problem error={error} />
    </Panel>
  );
}

function WalletCard({ wallet }: { wallet: Wallet }) {
  const { refresh } = useDashboard();

  return (
    <li className="border-rule bg-surface flex flex-col justify-between gap-5 border p-4 sm:p-6">
      <div className="grid min-w-0 gap-1">
        <Badge>{WALLET_LABELS[wallet.family]}</Badge>
        <LongId value={wallet.address} label="wallet address" />
      </div>
      {wallet.removable && (
        <div className="flex flex-col sm:flex-row">
          <ConfirmDialog
            id={`remove-wallet-${wallet.id}`}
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
        </div>
      )}
    </li>
  );
}
