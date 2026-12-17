import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import {
  ArrowRight,
  Fingerprint,
  KeyRound,
  Laptop,
  Layers,
  LayoutDashboard,
  LoaderCircle,
  TriangleAlert,
  WalletMinimal,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { loadAccount, ReauthenticateError, type Account } from "../account";
import { accessToken, hasLeft, signIn } from "../auth";
import { AccountBar } from "../components/account-bar";
import { Button } from "../components/ui/button";
import { DashboardProvider } from "../dashboard";
import { loadSessions, openActiveAccount, signOut, type DeviceSession } from "../device-sessions";
import { HEADER_SLOT } from "./__root";

export const Route = createFileRoute("/_dashboard")({ component: Dashboard });

type View =
  | { name: "loading" }
  | { name: "signed-out" }
  | { name: "stale" | "error"; message: string }
  | { name: "ready"; account: Account; sessions: DeviceSession[] };

type Fail = (cause: unknown) => void;

function Dashboard() {
  const [view, setView] = useState<View>({ name: "loading" });
  const [reopen, setReopen] = useState("");

  function fail(cause: unknown) {
    const message = cause instanceof Error ? cause.message : "Something went wrong. Try again.";
    setView({ name: cause instanceof ReauthenticateError ? "stale" : "error", message });
  }

  async function load() {
    try {
      if (!accessToken() && (hasLeft() || !(await openActiveAccount()))) {
        setView({ name: "signed-out" });
        return;
      }

      const [account, device] = await Promise.all([
        loadAccount(),
        loadSessions().catch(() => undefined),
      ]);
      setView({ name: "ready", account, sessions: device?.sessions ?? [] });
    } catch (cause) {
      fail(cause);
    }
  }

  useEffect(() => {
    if (location.hash) {
      setReopen(decodeURIComponent(location.hash.slice(1)));
      history.replaceState(history.state, "", location.pathname + location.search);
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
          <Button onClick={() => signIn(undefined, location.pathname).catch(fail)}>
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
      const { account, sessions } = view;
      const slot = document.querySelector(`#${HEADER_SLOT}`);
      const session = sessions.find(
        ({ accountSub }) => accountSub === account.identity.account_sub,
      );

      return (
        <DashboardProvider value={{ account, sessions, session, reopen, refresh: load, fail }}>
          {slot && createPortal(<AccountBar />, slot)}
          <div className="grid content-start [overflow-wrap:anywhere] lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
            <Sections account={account} />
            <div key={account.identity.account_sub} className="grid min-w-0 content-start gap-8">
              <Outlet />
            </div>
          </div>
        </DashboardProvider>
      );
    }
    // no default
  }
}

// A bar at the bottom of a phone, a column beside the page on a wide screen.
function Sections({ account }: { account: Account }) {
  const sections = [
    { to: "/", name: "Overview", icon: <LayoutDashboard /> },
    { to: "/apps", name: "Apps", icon: <Layers />, count: account.apps.length },
    { to: "/sessions", name: "Sessions", icon: <Laptop />, count: account.sessions.length },
    {
      to: "/passkeys",
      name: "Passkeys",
      icon: <KeyRound />,
      count: account.passkeys.passkeys.length,
    },
    {
      to: "/wallets",
      name: "Wallets",
      icon: <WalletMinimal />,
      count:
        account.wallets.wallets.length +
        account.passkeys.passkeys.filter(({ walletCapable }) => walletCapable).length,
    },
  ] as const;

  return (
    <nav
      aria-label="Account sections"
      data-sections
      className="border-rule bg-ink fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] lg:sticky lg:inset-x-auto lg:top-6 lg:bottom-auto lg:grid-cols-1 lg:self-start lg:border-0 lg:pb-0"
    >
      {sections.map((section) => (
        <Control
          key={section.to}
          render={<Link to={section.to} activeOptions={{ exact: section.to === "/" }} />}
          className="text-muted hover:text-paper aria-[current=page]:text-paper aria-[current=page]:border-signal aria-[current=page]:[&>svg]:text-signal lg:aria-[current=page]:bg-surface -mt-px flex min-h-14 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-[0.65rem] font-semibold lg:mt-0 lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:border-t-0 lg:border-l-2 lg:px-3 lg:text-sm [&>svg]:size-5 lg:[&>svg]:size-4"
        >
          {section.icon}
          {section.name}
          {"count" in section && (
            <span className="text-muted ml-auto hidden font-mono text-xs lg:inline">
              {section.count}
            </span>
          )}
        </Control>
      ))}
    </nav>
  );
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
        <Button
          className="w-full"
          onClick={() => signIn("select_account", location.pathname).catch(fail)}
        >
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
