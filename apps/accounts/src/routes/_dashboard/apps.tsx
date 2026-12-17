import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { useState } from "react";

import { remove, type App } from "../../account";
import { appHost, byApproval } from "../../apps";
import { clientId, leave } from "../../auth";
import { AddressSelect } from "../../components/address-select";
import { Avatar } from "../../components/avatar";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { Identifier } from "../../components/identifier";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Badge, Problem, useAction } from "../../components/panel";
import { Row, ROW_LINK, Rows } from "../../components/rows";
import { ScopeList } from "../../components/scope-list";
import { shareWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { formatDay } from "../../utils";

export const Route = createFileRoute("/_dashboard/apps")({
  component: Apps,
  validateSearch: (search): { app?: string } =>
    typeof search.app === "string" ? { app: search.app } : {},
});

// A short list needs no search.
const SEARCH_FROM = 8;

function Apps() {
  const { account } = useDashboard();
  const { app: selected } = Route.useSearch();
  const app = account.apps.find(({ id }) => id === selected);

  return app ? <AppPage key={app.id} app={app} /> : <AppList />;
}

function AppList() {
  const { account } = useDashboard();
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const shown = byApproval(account.apps).filter((app) =>
    `${app.name} ${appHost(app)}`.toLowerCase().includes(wanted),
  );

  return (
    <>
      <PageTitle title="Apps">
        The apps that can use this account. Open one to see what it can do, or to revoke it.
      </PageTitle>
      {account.apps.length >= SEARCH_FROM && (
        <label className="border-rule focus-within:border-paper flex max-w-md items-center gap-3 border px-4">
          <Search className="text-muted size-4 shrink-0" aria-hidden="true" />
          <Input
            aria-label="Find an app"
            placeholder="Find an app"
            value={filter}
            onValueChange={setFilter}
            className="placeholder:text-muted/60 min-h-11 w-full min-w-0 bg-transparent outline-none"
          />
        </label>
      )}
      {shown.length ? (
        <Rows>
          {shown.map((app) => (
            <Row
              key={app.id}
              icon={<Avatar name={app.name} tone="app" />}
              title={
                <Control render={<Link to="/apps" search={{ app: app.id }} />} className={ROW_LINK}>
                  {app.name}
                </Control>
              }
              badge={app.id === clientId() && <Badge>This app</Badge>}
              detail={`${appHost(app)} · Approved ${formatDay(app.approvedAt)}`}
            >
              <ArrowRight className="text-muted size-4 max-sm:hidden" aria-hidden="true" />
            </Row>
          ))}
        </Rows>
      ) : (
        <p className="text-muted">
          {wanted ? `No app matches “${filter}”.` : "No app has access to this account."}
        </p>
      )}
    </>
  );
}

function AppPage({ app }: { app: App }) {
  return (
    <>
      <Control
        render={<Link to="/apps" />}
        className="text-muted hover:text-paper -mb-2 flex min-h-11 items-center gap-2 justify-self-start text-sm font-semibold"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Apps
      </Control>
      <div className="flex min-w-0 items-center gap-4">
        <Avatar name={app.name} tone="app" large />
        <div className="grid min-w-0">
          {app.id === clientId() && <Badge>This app</Badge>}
          <h1 className="text-3xl leading-tight font-black tracking-tight sm:text-4xl">
            {app.name}
          </h1>
          <p className="text-muted">Approved {formatDay(app.approvedAt)}</p>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        <Identifier term="Client ID" value={app.id} />
        <Identifier term="Your ID in this app" value={app.pairwiseSub} />
      </dl>
      <section className="border-rule bg-surface grid items-start gap-x-12 gap-y-8 border p-4 sm:p-6 xl:auto-cols-fr xl:grid-flow-col [&>div]:border-t-0 [&>div]:pt-0">
        <ScopeList scopes={app.scopes} sees="It sees" can="It can" />
      </section>
      {app.scopes.includes("wallet") && <SharedWallet app={app} />}
      <RevokeApp app={app} />
    </>
  );
}

function SharedWallet({ app }: { app: App }) {
  const { account, refresh } = useDashboard();
  const { wallets, shared } = account.wallets;
  const { pending, error, run } = useAction(refresh);
  const current = shared.find((entry) => entry.app === app.id)?.address;
  const addresses = [
    ...new Set([
      ...wallets.map((wallet) => wallet.address),
      ...shared.flatMap((entry) => entry.address ?? []),
    ]),
  ];

  if (!current) {
    return null;
  }

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-bold">Wallet it sees</h2>
      <Problem error={error} />
      <div className="max-w-md">
        {addresses.length > 1 ? (
          <AddressSelect
            label={`Wallet ${app.name} sees`}
            confirm={`Changes which wallet address ${app.name} sees`}
            addresses={addresses}
            value={current}
            pending={Boolean(pending)}
            onChange={(next) => {
              void run("share", () => shareWallet(app.id, next));
            }}
          />
        ) : (
          <LongId value={current} label="wallet address" />
        )}
      </div>
    </section>
  );
}

function RevokeApp({ app }: { app: App }) {
  const { refresh } = useDashboard();
  const navigate = useNavigate();
  const self = app.id === clientId();

  return (
    <section className="border-rule grid gap-4 border-t pt-8 sm:flex sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h2 className="font-bold">Revoke access</h2>
        <p className="text-muted max-w-[60ch] text-sm">
          The app must ask you again. Tokens it already holds may work until they expire.
        </p>
      </div>
      <ConfirmDialog
        id={`revoke-app-${app.id}`}
        variant="destructive"
        trigger="Revoke access"
        label={`Revoke access for ${app.name}`}
        title={`Revoke access for ${app.name}?`}
        description={
          self
            ? "Accounts loses its permissions and you will be signed out of it."
            : `${app.name} loses its permissions and must ask you again. Tokens it already holds may work until they expire.`
        }
        confirm={`Revokes every permission ${app.name} holds`}
        action="Revoke access"
        pending="Revoking access"
        onConfirm={async () => {
          await remove("apps", app.id);
          if (self) {
            leave();
            return;
          }
          await navigate({ to: "/apps" });
          await refresh();
        }}
      />
    </section>
  );
}
