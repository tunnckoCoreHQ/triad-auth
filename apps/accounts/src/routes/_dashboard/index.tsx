import { createFileRoute, Link } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { IdCard, KeyRound, Laptop, Layers } from "lucide-react";
import { WALLET_NAMES } from "wallets/profiles";

import { deleteAccount } from "../../auth";
import { AppSummary, byApproval } from "../../components/app-summary";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Panel } from "../../components/panel";
import { useDashboard } from "../../dashboard";
import { forgetAccount, sessionName, sourceName } from "../../device-sessions";
import { formatDay, shortId } from "../../utils";

export const Route = createFileRoute("/_dashboard/")({ component: Overview });

const RECENT_APPS = 6;
const RECENT_SESSIONS = 3;
const LINK = "text-muted hover:text-paper -my-3 flex min-h-11 items-center text-sm font-semibold";

function Overview() {
  return (
    <>
      <PageTitle title="Overview">What can reach this account, and the ways it signs in.</PageTitle>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <RecentApps />
        <div className="grid min-w-0 items-start gap-6 sm:max-xl:grid-cols-2">
          <RecentSessions />
          <SignInMethods />
        </div>
      </div>
      <Identifiers />
      <DeleteAccount />
    </>
  );
}

function RecentApps() {
  const { account } = useDashboard();
  const recent = byApproval(account.apps).slice(0, RECENT_APPS);

  return (
    <Panel
      icon={<Layers />}
      title="Recent apps"
      action={
        <Control render={<Link to="/apps" />} className={LINK}>
          All {account.apps.length}
        </Control>
      }
    >
      {recent.length ? (
        <ul className="divide-rule border-rule -mb-3 divide-y border-t sm:-mb-4">
          {recent.map((app) => (
            <li key={app.id}>
              <Control
                render={<Link to="/apps" search={{ app: app.id }} />}
                className="hover:text-signal flex min-h-16 items-center gap-3 py-3"
              >
                <AppSummary app={app} />
                <span className="text-muted ml-auto shrink-0 text-sm max-sm:hidden">
                  {formatDay(app.approvedAt)}
                </span>
              </Control>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">No apps have access to your account.</p>
      )}
    </Panel>
  );
}

function RecentSessions() {
  const { account } = useDashboard();
  const sessions = account.sessions.slice(0, RECENT_SESSIONS);

  return (
    <Panel
      icon={<Laptop />}
      title="Sessions"
      action={
        <Control render={<Link to="/sessions" />} className={LINK}>
          All {account.sessions.length}
        </Control>
      }
    >
      <ul className="grid gap-3">
        {sessions.map((session) => (
          <Line
            key={session.id}
            name={sessionName(session)}
            detail={session.current ? "This browser" : formatDay(session.createdAt)}
          />
        ))}
      </ul>
    </Panel>
  );
}

function SignInMethods() {
  const { account, session } = useDashboard();
  const { passkeys } = account.passkeys;
  const { wallets } = account.wallets;

  return (
    <Panel icon={<KeyRound />} title="Signs in with">
      <ul className="grid gap-3">
        {session && (
          <Line
            name={sourceName(session.provider)}
            detail={shortId(session.label ?? session.accountSub)}
          />
        )}
        {passkeys
          .filter(({ role }) => role === "attached")
          .map((passkey) => (
            <Line key={passkey.id} name={passkey.name ?? "Unnamed passkey"} detail="Passkey" />
          ))}
        {wallets
          .filter(({ removable }) => removable)
          .map((wallet) => (
            <Line
              key={wallet.id}
              name={shortId(wallet.address)}
              detail={`${WALLET_NAMES[wallet.family]} wallet`}
            />
          ))}
      </ul>
    </Panel>
  );
}

function Line({ name, detail }: { name: string; detail: string }) {
  return (
    <li className="flex min-w-0 items-baseline justify-between gap-3">
      <span className="truncate font-semibold">{name}</span>
      <span className="text-muted truncate text-sm">{detail}</span>
    </li>
  );
}

function Identifiers() {
  const { identity } = useDashboard().account;

  return (
    <Panel icon={<IdCard />} title="Your IDs">
      <dl className="grid gap-4 sm:grid-cols-3">
        <Identifier term="Account ID" value={identity.account_sub} />
        <Identifier term="Provider ID" value={identity.provider_sub} />
        <Identifier term="ID in Accounts" value={identity.sub} />
      </dl>
    </Panel>
  );
}

function Identifier({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-1">
      <dt className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">{term}</dt>
      <dd className="min-w-0">
        <LongId value={value} label={term} />
      </dd>
    </div>
  );
}

function DeleteAccount() {
  return (
    <section className="border-danger/60 grid gap-4 border p-4 sm:flex sm:items-center sm:justify-between sm:p-6">
      <div className="grid gap-1">
        <h2 className="text-danger text-lg font-bold">Delete account</h2>
        <p className="text-muted text-sm">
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
