import { createFileRoute, Link } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { ArrowRight, KeyRound, Laptop, Layers, WalletMinimal } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { WALLET_NAMES } from "wallets/profiles";

import { deleteAccount, passkeyName } from "../../account";
import { byApproval } from "../../apps";
import { Avatar } from "../../components/avatar";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { Identifier } from "../../components/identifier";
import { ROW_LINK } from "../../components/rows";
import { useDashboard } from "../../dashboard";
import { forgetAccount, sessionName, sourceName } from "../../device-sessions";
import { formatDay, shortId } from "../../utils";

export const Route = createFileRoute("/_dashboard/")({ component: Overview });

const SHOWN = 3;
const walletLink = (passkey: string) => <Link to="/wallets/$passkey" params={{ passkey }} />;

function Overview() {
  const { account } = useDashboard();
  const { passkeys } = account.passkeys;

  return (
    <>
      <Identity />
      <div className="grid gap-4 sm:auto-rows-fr sm:grid-cols-2 sm:gap-6">
        <Section
          to="/apps"
          icon={<Layers />}
          title="Apps"
          empty="No app has access to this account."
          lines={byApproval(account.apps).map((app) => ({
            key: app.id,
            name: app.name,
            detail: formatDay(app.approvedAt),
            link: <Link to="/apps" search={{ app: app.id }} />,
          }))}
        />
        <Section
          to="/sessions"
          icon={<Laptop />}
          title="Sessions"
          empty="No active session."
          lines={account.sessions.map((session) => ({
            key: session.id,
            name: sessionName(session),
            detail: session.current ? "This browser" : formatDay(session.createdAt),
          }))}
        />
        <Section
          to="/passkeys"
          icon={<KeyRound />}
          title="Passkeys"
          empty="Attach one to sign in without a provider."
          lines={passkeys.map((passkey) => ({
            key: passkey.id,
            name: passkeyName(passkey),
            detail: passkey.walletCapable ? "With wallet" : formatDay(passkey.createdAt),
            link: passkey.walletCapable ? walletLink(passkey.id) : <Link to="/passkeys" />,
          }))}
        />
        <Section
          to="/wallets"
          icon={<WalletMinimal />}
          title="Wallets"
          empty="Make one from a passkey, or attach your own."
          lines={[
            ...passkeys
              .filter(({ walletCapable }) => walletCapable)
              .map((passkey) => ({
                key: passkey.id,
                name: passkeyName(passkey),
                detail: "Passkey wallet",
                link: walletLink(passkey.id),
              })),
            ...account.wallets.wallets.map((wallet) => ({
              key: wallet.id,
              name: shortId(wallet.address),
              detail: WALLET_NAMES[wallet.family],
              link: <Link to="/wallets" />,
            })),
          ]}
        />
      </div>
      <DeleteAccount />
    </>
  );
}

function Identity() {
  const { account, session } = useDashboard();
  const { identity } = account;
  const name = session?.label ?? identity.account_sub;

  return (
    <section className="border-rule bg-surface grid border">
      <div className="flex min-w-0 items-center gap-4 p-4 sm:p-6">
        <Avatar name={name} tone="account" large />
        <div className="grid min-w-0">
          <h1 className="truncate text-2xl leading-tight font-black tracking-tight sm:text-4xl">
            {shortId(name)}
          </h1>
          <p className="text-muted">
            {session ? `Signs in with ${sourceName(session.provider)}` : "Triad account"}
          </p>
        </div>
      </div>
      <dl className="border-rule flex flex-wrap gap-x-10 gap-y-4 border-t p-4 sm:px-6">
        <Identifier term="Account ID" value={identity.account_sub} />
        <Identifier term="Provider ID" value={identity.provider_sub} />
      </dl>
    </section>
  );
}

// The first lines of a page, and the way to it. Every section has the same size.
function Section({
  to,
  icon,
  title,
  empty,
  lines,
}: {
  to: "/apps" | "/sessions" | "/passkeys" | "/wallets";
  icon: ReactNode;
  title: string;
  empty: string;
  lines: Array<{ key: string; name: string; detail: string; link?: ReactElement }>;
}) {
  return (
    <section className="border-rule bg-surface flex min-w-0 flex-col border">
      <Control
        render={<Link to={to} />}
        className="border-rule hover:text-signal flex min-h-14 items-center gap-3 border-b px-4 sm:px-6"
      >
        <span className="text-signal [&>svg]:size-5" aria-hidden="true">
          {icon}
        </span>
        <span className="text-lg font-bold">{title}</span>
        <span className="text-muted font-mono text-sm">{lines.length}</span>
        <ArrowRight className="text-muted ml-auto size-4" aria-hidden="true" />
      </Control>
      <ul className="py-2">
        {lines.slice(0, SHOWN).map(({ key, name, detail, link }) => (
          <li
            key={key}
            className="has-[a]:hover:bg-ink relative flex min-h-11 min-w-0 items-center justify-between gap-4 px-4 sm:px-6"
          >
            {link ? (
              <Control render={link} className={`${ROW_LINK} min-w-0 truncate font-semibold`}>
                {name}
              </Control>
            ) : (
              <span className="truncate font-semibold">{name}</span>
            )}
            <span className="text-muted shrink-0 text-sm">{detail}</span>
          </li>
        ))}
        {lines.length > SHOWN && (
          <li className="text-muted flex min-h-11 items-center px-4 text-sm sm:px-6">
            and {lines.length - SHOWN} more
          </li>
        )}
        {!lines.length && (
          <li className="text-muted flex min-h-11 items-center px-4 sm:px-6">{empty}</li>
        )}
      </ul>
    </section>
  );
}

function DeleteAccount() {
  return (
    <section className="border-rule grid gap-4 border-t pt-8 sm:flex sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h2 className="font-bold">Delete account</h2>
        <p className="text-muted max-w-[60ch] text-sm">
          Permanently deletes this account. Triad asks you to sign in again first if your last
          sign-in is older than 5 minutes.
        </p>
      </div>
      <ConfirmDialog
        id="delete-account"
        variant="destructive"
        trigger="Delete account"
        label="Delete account"
        title="Delete your Triad account?"
        description="This permanently deletes the account, its profile, sessions, consents, grants and device records. Tokens already issued may work until they expire. This cannot be undone."
        confirm="Permanently deletes this Triad account"
        action="Delete account"
        pending="Deleting account"
        onConfirm={async () => {
          await deleteAccount();
          await forgetAccount();
        }}
      />
    </section>
  );
}
