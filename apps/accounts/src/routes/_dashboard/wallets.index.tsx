import { createFileRoute, Link } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ArrowRight, ChevronDown, KeyRound, LoaderCircle, WalletMinimal } from "lucide-react";
import { hasInjectedWallet } from "wallets/injected";
import { WALLET_FAMILIES, WALLET_NAMES } from "wallets/profiles";

import { passkeyName, remove, type Wallet } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { EnableWallet } from "../../components/enable-wallet";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Problem, useAction } from "../../components/panel";
import { Row, ROW_LINK, Rows, SectionTitle } from "../../components/rows";
import { buttonVariants } from "../../components/ui/button";
import { attachWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { shortId } from "../../utils";

export const Route = createFileRoute("/_dashboard/wallets/")({ component: Wallets });

function Wallets() {
  return (
    <>
      <PageTitle title="Wallets">
        Wallets you made from a passkey, and wallets you attached to sign in with.
      </PageTitle>
      <PasskeyWallets />
      <AttachedWallets />
    </>
  );
}

function PasskeyWallets() {
  const { account, refresh } = useDashboard();
  const { passkeys } = account.passkeys;
  const action = useAction(refresh);

  return (
    <section className="grid gap-3">
      <SectionTitle title="Passkey wallets" />
      <Problem error={action.error} />
      {passkeys.length ? (
        <Rows>
          {passkeys.map((passkey) => (
            <Row
              key={passkey.id}
              icon={<KeyRound />}
              title={
                passkey.walletCapable ? (
                  <Control
                    render={<Link to="/wallets/$passkey" params={{ passkey: passkey.id }} />}
                    className={ROW_LINK}
                  >
                    {passkeyName(passkey)}
                  </Control>
                ) : (
                  passkeyName(passkey)
                )
              }
              detail={passkey.walletCapable ? "EVM, Solana and Bitcoin" : "No wallet"}
            >
              {passkey.walletCapable ? (
                <ArrowRight className="text-muted size-4 max-sm:hidden" aria-hidden="true" />
              ) : (
                <EnableWallet passkey={passkey} action={action} />
              )}
            </Row>
          ))}
        </Rows>
      ) : (
        <p className="text-muted">
          A passkey can hold a wallet.{" "}
          <Link to="/passkeys" className="text-paper underline underline-offset-4">
            Attach a passkey
          </Link>{" "}
          first.
        </p>
      )}
    </section>
  );
}

function AttachedWallets() {
  const { account, refresh } = useDashboard();
  const { wallets, attachable } = account.wallets;
  const action = useAction(refresh);

  return (
    <section className="grid gap-3">
      <SectionTitle title="Attached wallets">
        {attachable && <AttachWallet action={action} />}
      </SectionTitle>
      <Problem error={action.error} />
      {wallets.length ? (
        <Rows>
          {wallets.map((wallet) => (
            <WalletRow key={wallet.id} wallet={wallet} />
          ))}
        </Rows>
      ) : (
        <p className="text-muted">
          {attachable
            ? "No wallet is attached. An attached wallet signs in to this account."
            : "This account signs in with a wallet or key, so it cannot attach other wallets."}
        </p>
      )}
    </section>
  );
}

function AttachWallet({ action }: { action: ReturnType<typeof useAction> }) {
  return (
    <Menu>
      <MenuTrigger
        disabled={Boolean(action.pending)}
        className={buttonVariants({ variant: "outline" })}
      >
        {action.pending ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <ChevronDown aria-hidden="true" />
        )}
        Attach wallet
      </MenuTrigger>
      <MenuContent align="end" className="border-rule bg-surface text-paper w-64 border p-1">
        {WALLET_FAMILIES.map((family) => {
          const found = hasInjectedWallet(family);

          return (
            <MenuItem
              key={family}
              disabled={!found}
              data-agent-confirm={`Adds this browser's ${WALLET_NAMES[family]} wallet to this Triad account`}
              onSelect={() => {
                void action.run(family, () => attachWallet(family));
              }}
              className="data-highlighted:bg-ink flex min-h-12 cursor-pointer items-center justify-between gap-3 px-3 text-sm font-semibold data-disabled:cursor-default data-disabled:opacity-50"
            >
              {WALLET_NAMES[family]}
              {!found && <span className="text-xs font-normal">Not in this browser</span>}
            </MenuItem>
          );
        })}
      </MenuContent>
    </Menu>
  );
}

function WalletRow({ wallet }: { wallet: Wallet }) {
  const { refresh } = useDashboard();

  return (
    <Row
      icon={<WalletMinimal />}
      title={<LongId value={wallet.address} label="wallet address" />}
      detail={`${WALLET_NAMES[wallet.family]} · signs in to this account`}
    >
      {wallet.removable && (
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
      )}
    </Row>
  );
}
