import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { ArrowLeft, Search } from "lucide-react";
import { useState } from "react";

import { remove, type App } from "../../account";
import { clientId, leave } from "../../auth";
import { AddressSelect } from "../../components/address-select";
import { AppSummary, appHost, byApproval } from "../../components/app-summary";
import { Avatar } from "../../components/avatar";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { Identifier } from "../../components/identifier";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Badge, Problem, useAction } from "../../components/panel";
import { ScopeList } from "../../components/scope-list";
import { shareWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";
import { formatDay } from "../../utils";

export const Route = createFileRoute("/_dashboard/apps")({
  component: Apps,
  validateSearch: (search): { app?: string } =>
    typeof search.app === "string" ? { app: search.app } : {},
});

function Apps() {
  const { account } = useDashboard();
  const { app: selected } = Route.useSearch();
  const [filter, setFilter] = useState("");
  const apps = byApproval(account.apps);
  const wanted = filter.trim().toLowerCase();
  const shown = apps.filter((app) => `${app.name} ${appHost(app)}`.toLowerCase().includes(wanted));
  const open = apps.find(({ id }) => id === selected);
  // A wide screen has room for an app beside the list, so it never shows an empty half.
  const beside = open ?? shown[0];

  return (
    <>
      <div className={open ? "max-lg:hidden" : undefined}>
        <PageTitle title="Apps">
          Apps you approved, what each one sees and what it can do with your account.
        </PageTitle>
      </div>
      {apps.length ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <div className={`border-rule bg-surface grid border ${open ? "max-lg:hidden" : ""}`}>
            <label className="border-rule focus-within:border-paper flex items-center gap-3 border-b px-4">
              <Search className="text-muted size-4 shrink-0" aria-hidden="true" />
              <Input
                aria-label="Find an app"
                placeholder="Find an app"
                value={filter}
                onValueChange={setFilter}
                className="placeholder:text-muted/60 min-h-12 w-full min-w-0 bg-transparent outline-none"
              />
            </label>
            {shown.length ? (
              <ul className="divide-rule divide-y lg:max-h-[36rem] lg:overflow-y-auto">
                {shown.map((app) => (
                  <li key={app.id}>
                    <Control
                      render={<Link to="/apps" search={{ app: app.id }} resetScroll={false} />}
                      data-selected={app.id === beside?.id || undefined}
                      className="hover:bg-ink lg:data-selected:border-signal lg:data-selected:bg-ink flex min-h-16 items-center gap-3 border-l-2 border-transparent px-4 py-3"
                    >
                      <AppSummary app={app} />
                    </Control>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted p-4">No app matches “{filter}”.</p>
            )}
          </div>
          {beside && (
            <div className={open ? undefined : "max-lg:hidden"}>
              <AppDetails key={beside.id} app={beside} />
            </div>
          )}
        </div>
      ) : (
        <p className="text-muted">No apps have access to your account.</p>
      )}
    </>
  );
}

function AppDetails({ app }: { app: App }) {
  const { refresh } = useDashboard();
  const navigate = useNavigate();
  const self = app.id === clientId();

  return (
    <div className="grid gap-4">
      <Control
        render={<Link to="/apps" />}
        className="text-muted hover:text-paper flex min-h-11 items-center gap-2 justify-self-start text-sm font-semibold lg:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All apps
      </Control>
      <section className="border-rule bg-surface grid gap-5 border p-4 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={app.name} tone="app" large />
          <div className="grid min-w-0">
            {self && <Badge>This app</Badge>}
            <h2 className="text-2xl leading-tight font-bold">{app.name}</h2>
            <p className="text-muted text-sm">Approved {formatDay(app.approvedAt)}</p>
          </div>
        </div>
        <dl className="grid gap-4">
          <Identifier term="Client ID" value={app.id} />
          <Identifier term="Your ID in this app" value={app.pairwiseSub} />
        </dl>
        <ScopeList scopes={app.scopes} sees="It sees" can="It can" />
        {app.scopes.includes("wallet") && <SharedWallet app={app} />}
        <div className="border-rule grid gap-4 border-t pt-4 sm:flex sm:items-center sm:justify-between">
          <p className="text-muted max-w-[45ch] text-sm">
            After you revoke access, the app must ask you again. Tokens it already holds may work
            until they expire.
          </p>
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
        </div>
      </section>
    </div>
  );
}

function SharedWallet({ app }: { app: App }) {
  const { account, refresh } = useDashboard();
  const { wallets, shared } = account.wallets;
  const current = shared.find((entry) => entry.app === app.id)?.address;
  const addresses = [
    ...new Set([
      ...wallets.map((wallet) => wallet.address),
      ...shared.flatMap((entry) => entry.address ?? []),
    ]),
  ];
  const { pending, error, run } = useAction(refresh);

  if (!current) {
    return null;
  }

  return (
    <div className="border-rule grid gap-3 border-t pt-4">
      <h3 className="font-mono text-[0.7rem] tracking-widest uppercase">Wallet it sees</h3>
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
      <Problem error={error} />
    </div>
  );
}
