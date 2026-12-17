import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  Fingerprint,
  Laptop,
  Layers,
  LoaderCircle,
  Settings,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  clientId,
  deleteAccount,
  loadAccount,
  ReauthenticateError,
  remove,
  leave,
  signedIn,
  signIn,
  type Account,
  type App,
  type Session,
} from "../auth";
import { AccountName } from "../components/account-name";
import { ConfirmDialog } from "../components/confirm-dialog";
import { LongId } from "../components/long-id";
import { Badge, Panel, Row } from "../components/panel";
import { Passkeys } from "../components/passkeys";
import { Button } from "../components/ui/button";
import { Wallets } from "../components/wallets";
import { forgetAccount, loadSessions, signOut, type DeviceSession } from "../device-sessions";
import { formatDate } from "../utils";

export const Route = createFileRoute("/")({ component: Accounts });

type View =
  | { name: "loading" }
  | { name: "signed-out" }
  | { name: "stale" | "error"; message: string }
  | { name: "ready"; account: Account; session?: DeviceSession };

type Fail = (cause: unknown) => void;

function Accounts() {
  const [view, setView] = useState<View>({ name: "loading" });
  const [reopen, setReopen] = useState("");

  function fail(cause: unknown) {
    const message = cause instanceof Error ? cause.message : "Something went wrong. Try again.";
    setView({ name: cause instanceof ReauthenticateError ? "stale" : "error", message });
  }

  async function load() {
    try {
      const [account, device] = await Promise.all([
        loadAccount(),
        loadSessions().catch(() => undefined),
      ]);
      const session = device?.sessions?.find(
        ({ accountSub }) => accountSub === account.identity.account_sub,
      );
      setView({ name: "ready", account, session });
    } catch (cause) {
      fail(cause);
    }
  }

  useEffect(() => {
    if (location.hash) {
      setReopen(decodeURIComponent(location.hash.slice(1)));
      history.replaceState(history.state, "", "/");
    }
    if (!signedIn()) {
      setView({ name: "signed-out" });
      return;
    }
    void load();
  }, []);

  switch (view.name) {
    case "loading": {
      return (
        <p
          role="status"
          className="text-muted flex items-center gap-3 self-center justify-self-center"
        >
          <LoaderCircle className="text-signal size-5 animate-spin" aria-hidden="true" /> Opening
          Accounts…
        </p>
      );
    }
    case "signed-out": {
      return <Welcome fail={fail} />;
    }
    case "stale": {
      return (
        <Notice title="Sign in again" message={view.message}>
          <Button onClick={() => signIn().catch(fail)}>
            Sign in again <ArrowRight />
          </Button>
          <Button variant="outline" onClick={() => signOut().catch(fail)}>
            Sign out
          </Button>
        </Notice>
      );
    }
    case "error": {
      return (
        <Notice title="Something went wrong" message={view.message}>
          <Button
            onClick={() => {
              setView({ name: "loading" });
              void load();
            }}
          >
            Try again
          </Button>
          <Button variant="outline" onClick={() => signOut().catch(fail)}>
            Sign out
          </Button>
        </Notice>
      );
    }
    case "ready": {
      return (
        <Dashboard
          account={view.account}
          session={view.session}
          reopen={reopen}
          refresh={load}
          fail={fail}
        />
      );
    }
    // no default
  }
}

function Welcome({ fail }: { fail: Fail }) {
  return (
    <section className="grid content-center items-center gap-8 sm:grid-cols-2 sm:gap-[6vw]">
      <div
        className="bg-signal text-ink grid h-40 place-items-center overflow-hidden sm:order-1 sm:aspect-square sm:h-auto"
        aria-hidden="true"
      >
        <Fingerprint strokeWidth={0.85} className="h-auto w-3/4 rotate-20 sm:w-[85%]" />
      </div>
      <div className="grid gap-6 sm:gap-8">
        <h1 className="text-[clamp(3rem,14vw,5.75rem)] leading-[0.9] font-black tracking-tighter uppercase sm:text-[min(8vw,5.75rem)]">
          Your
          <br />
          <span className="text-signal">account.</span>
        </h1>
        <p className="text-muted max-w-[37ch] text-lg">
          See where you’re signed in, manage connected apps and control access to your Triad
          account.
        </p>
        <Button className="w-full" onClick={() => signIn("select_account").catch(fail)}>
          Sign in with Triad <ArrowRight />
        </Button>
      </div>
    </section>
  );
}

function Notice({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: ReactNode;
}) {
  return (
    <section className="border-rule bg-surface grid max-w-md gap-5 self-center justify-self-center border p-6">
      <h1 className="flex items-center gap-3 text-2xl font-black uppercase">
        <TriangleAlert className="text-signal" /> {title}
      </h1>
      <p role="alert" className="text-muted">
        {message}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">{children}</div>
    </section>
  );
}

function Dashboard({
  account,
  session,
  reopen,
  refresh,
  fail,
}: {
  account: Account;
  session?: DeviceSession;
  reopen: string;
  refresh: () => Promise<void>;
  fail: Fail;
}) {
  const { identity, sessions, apps, passkeys, wallets } = account;
  useEffect(() => {
    if (reopen) {
      document.querySelector(`#${CSS.escape(reopen)}`)?.scrollIntoView();
    }
  }, [reopen]);

  return (
    <div className="mx-auto grid w-full max-w-3xl content-start gap-6 [overflow-wrap:anywhere]">
      <div className="grid gap-3">
        <h1 className="text-[clamp(2.5rem,10vw,4.5rem)] leading-[0.9] font-black tracking-tighter uppercase">
          Your <span className="text-signal">account.</span>
        </h1>
        <p className="text-muted">
          Sign-in methods, sessions, connected apps and access for this Triad account.
        </p>
      </div>

      <Panel icon={<UserRound />} title="Identity">
        {session && <AccountName session={session} />}
        <dl className="grid gap-4 sm:gap-3">
          <Identifier term="Account ID" value={identity.account_sub} />
          <Identifier term="Provider ID" value={identity.provider_sub} />
          <Identifier term="ID in Accounts" value={identity.sub} />
        </dl>
        <p className="text-muted text-sm">
          Triad keeps each account separate and never links them.
        </p>
        <Button
          className="sm:justify-self-start"
          onClick={() => signIn("select_account").catch(fail)}
        >
          Switch or add account
        </Button>
      </Panel>

      <Passkeys {...passkeys} reopen={reopen} refresh={refresh} />

      <Wallets {...wallets} reopen={reopen} refresh={refresh} />

      <Panel icon={<Laptop />} title="Sessions" count={sessions.length}>
        {sessions.length ? (
          <ul className="grid gap-4">
            {sessions.map((session) => (
              <SessionRow key={session.id} session={session} reopen={reopen} refresh={refresh} />
            ))}
          </ul>
        ) : (
          <p className="text-muted">No active sessions.</p>
        )}
      </Panel>

      <Panel icon={<Layers />} title="Connected apps" count={apps.length}>
        {apps.length ? (
          <>
            <p className="text-muted text-sm">
              Revoking access removes the stored approval. Tokens an app already holds may work
              until they expire.
            </p>
            <ul className="grid gap-4">
              {apps.map((app) => (
                <AppRow key={app.id} app={app} reopen={reopen} refresh={refresh} />
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted">No apps have access to your account.</p>
        )}
      </Panel>

      <Panel icon={<Settings />} title="Settings">
        <ul className="grid gap-4">
          <Row>
            <div className="grid gap-1">
              <h3 className="font-semibold">Sign out</h3>
              <p className="text-muted text-sm">
                Signs this account out of Triad in this browser. Your other accounts and the apps
                you use with Triad stay signed in.
              </p>
            </div>
            <Button variant="outline" onClick={() => signOut().catch(fail)}>
              Sign out
            </Button>
          </Row>
        </ul>
      </Panel>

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
          open={reopen === "delete-account"}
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
    </div>
  );
}

function Identifier({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-1 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-4">
      <dt className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">{term}</dt>
      <dd className="min-w-0">
        <LongId value={value} label={term} />
      </dd>
    </div>
  );
}

function SessionRow({
  session,
  reopen,
  refresh,
}: {
  session: Session;
  reopen: string;
  refresh: () => Promise<void>;
}) {
  const device = deviceName(session.userAgent);
  const id = `end-session-${session.id}`;

  return (
    <Row>
      <div className="grid gap-1">
        {session.current && <Badge>This browser</Badge>}
        <h3 className="font-semibold" title={session.userAgent ?? undefined}>
          {device}
        </h3>
        <p className="text-muted text-sm">
          {session.ipAddress && <>{session.ipAddress} · </>}Signed in{" "}
          {formatDate(session.createdAt)}
          <br />
          Expires {formatDate(session.expiresAt)}
        </p>
      </div>
      <ConfirmDialog
        id={id}
        open={reopen === id}
        trigger="End session"
        label={`End session: ${device}, signed in ${formatDate(session.createdAt)}`}
        title={session.current ? "End this session?" : `End the session on ${device}?`}
        description={
          session.current
            ? "You will be signed out of Triad in this browser and of Accounts."
            : "That device must sign in again to use Triad."
        }
        confirm={`Ends the Triad session on ${device}`}
        action="End session"
        pending="Ending session"
        onConfirm={async () => {
          await remove("sessions", session.id);
          if (session.current) {
            await forgetAccount();
            return;
          }
          await refresh();
        }}
      />
    </Row>
  );
}

function AppRow({
  app,
  reopen,
  refresh,
}: {
  app: App;
  reopen: string;
  refresh: () => Promise<void>;
}) {
  const self = app.id === clientId();
  const id = `revoke-app-${app.id}`;

  return (
    <Row>
      <div className="grid min-w-0 gap-2">
        {self && <Badge>This app</Badge>}
        <h3 className="font-semibold">{app.name}</h3>
        <ul className="flex flex-wrap gap-1.5" aria-label={`Permissions for ${app.name}`}>
          {app.scopes.map((scope) => (
            <li key={scope} className="border-rule text-muted border px-2 py-0.5 font-mono text-xs">
              {scope}
            </li>
          ))}
        </ul>
      </div>
      <ConfirmDialog
        id={id}
        open={reopen === id}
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
          await refresh();
        }}
      />
    </Row>
  );
}

const browsers = [
  ["Edg/", "Edge"],
  ["Firefox/", "Firefox"],
  ["Chrome/", "Chrome"],
  ["Safari/", "Safari"],
];
const systems = [
  ["Android", "Android"],
  ["iPhone", "iOS"],
  ["iPad", "iPadOS"],
  ["Mac OS X", "macOS"],
  ["Windows", "Windows"],
  ["Linux", "Linux"],
];

function deviceName(userAgent: string | null) {
  if (!userAgent) {
    return "Unknown device";
  }

  const browser = browsers.find(([token]) => userAgent.includes(token))?.[1];
  const system = systems.find(([token]) => userAgent.includes(token))?.[1];
  if (!browser && !system) {
    return userAgent;
  }

  return [browser ?? "Browser", system].filter(Boolean).join(" on ");
}
