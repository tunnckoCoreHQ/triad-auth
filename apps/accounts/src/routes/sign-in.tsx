import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { createFileRoute } from "@tanstack/react-router";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { PASSKEY_USERNAME_PATTERN } from "identity/passkey-username";
import {
  IDENTITY_SOURCE_NAMES,
  SOCIAL_PROVIDERS,
  isAuthenticationProvider,
} from "identity/sources";
import { KeyRound, LoaderCircle, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { hasInjectedWallet } from "wallets/injected";
import { WALLET_FAMILIES, WALLET_NAMES } from "wallets/profiles";

import { Badge, Panel, Row } from "../components/panel";
import { Failure, Loading, Screen, useStep } from "../components/screen";
import { Button } from "../components/ui/button";
import {
  continueAs,
  loadSessions,
  readSignInRequest,
  registerPasskey,
  signInWithPasskey,
  signInWithProvider,
  signInWithWallet,
  supports,
  type DeviceSession,
  type SignInRequest,
} from "../sign-in";
import { disjunction } from "../utils";

export const Route = createFileRoute("/sign-in")({ component: SignIn });

type Sessions = Awaited<ReturnType<typeof loadSessions>>;

function sourceName(provider: string) {
  return isAuthenticationProvider(provider) ? IDENTITY_SOURCE_NAMES[provider] : provider;
}

function SignIn() {
  const [request] = useState(() => {
    try {
      return location.search ? readSignInRequest() : undefined;
    } catch (cause) {
      return cause instanceof Error ? cause : new Error(String(cause));
    }
  });
  const [sessions, setSessions] = useState<Sessions>();
  const [loadError, setLoadError] = useState<unknown>();
  const step = useStep();

  async function load() {
    setLoadError(undefined);
    try {
      setSessions(await loadSessions());
    } catch (cause) {
      setLoadError(cause);
    }
  }

  useEffect(() => {
    if (!request) {
      location.replace("/");
      return;
    }
    if (!(request instanceof Error)) {
      void load();
    }
  }, [request]);

  if (!request) {
    return null;
  }
  if (request instanceof Error) {
    return (
      <Screen eyebrow="Triad sign-in" title="Sign" accent="in.">
        <Failure error={request}>
          <Button asChild variant="outline">
            <a href="/">Go to Accounts</a>
          </Button>
        </Failure>
      </Screen>
    );
  }

  const lede = request.fresh
    ? "The application asks you to sign in again."
    : request.returnTo
      ? "Sign in to Triad to continue the wallet request."
      : sessions?.sessions?.length
        ? "Choose a signed-in account or sign in with another credential."
        : "Choose how to sign in.";

  return (
    <Screen eyebrow="Triad sign-in" title="Sign" accent="in." lede={lede}>
      {!sessions && !loadError && <Loading>Loading your session…</Loading>}
      <Failure error={loadError}>
        <Button variant="outline" onClick={load}>
          Try again
        </Button>
      </Failure>
      {sessions && (
        <>
          {!request.fresh && sessions.sessions === undefined && (
            <p className="text-muted text-sm">
              Your signed-in accounts could not be listed. Sign in below or try again later.
            </p>
          )}
          {!request.fresh && Boolean(sessions.sessions?.length) && (
            <SignedInAccounts
              request={request}
              sessions={sessions.sessions ?? []}
              activeAccountSub={sessions.activeAccountSub}
              step={step}
            />
          )}
          <Credentials request={request} step={step} />
          <Failure error={step.error} />
        </>
      )}
    </Screen>
  );
}

function SignedInAccounts({
  request,
  sessions,
  activeAccountSub,
  step,
}: {
  request: SignInRequest;
  sessions: DeviceSession[];
  activeAccountSub?: string;
  step: ReturnType<typeof useStep>;
}) {
  return (
    <Panel icon={<UsersRound />} title="Signed-in accounts" count={sessions.length}>
      <p className="text-muted text-sm">
        This browser can stay signed in to several Triad accounts. Triad keeps them separate and
        never links them.
      </p>
      <ul className="grid gap-4">
        {sessions.map((session) => {
          const name = sourceName(session.provider);
          const key = `continue-${session.token}`;

          return (
            <Row key={session.token}>
              <div className="grid min-w-0 gap-1">
                {session.accountSub === activeAccountSub && <Badge>Active</Badge>}
                <h3 className="font-semibold">{name}</h3>
                <code className="text-muted font-mono text-xs">{session.accountSub}</code>
              </div>
              {supports(request, session.provider) ? (
                <Button
                  disabled={Boolean(step.pending)}
                  aria-label={`Continue as ${name} account ${session.accountSub}`}
                  data-agent-confirm={`Continues to the application as this ${name} account`}
                  onClick={() => step.run(key, () => continueAs(request, session))}
                >
                  {step.pending === key && (
                    <LoaderCircle className="animate-spin" aria-hidden="true" />
                  )}
                  {step.pending === key ? "Continuing" : "Continue"}
                </Button>
              ) : (
                <p className="text-muted font-mono text-xs uppercase">
                  Cannot share the requested claims
                </p>
              )}
            </Row>
          );
        })}
      </ul>
    </Panel>
  );
}

function Credentials({
  request,
  step,
}: {
  request: SignInRequest;
  step: ReturnType<typeof useStep>;
}) {
  const [username, setUsername] = useState("");
  const [signing, setSigning] = useState(false);
  const passkeys = browserSupportsWebAuthn();
  const providers = SOCIAL_PROVIDERS.filter((provider) => supports(request, provider));
  const wallets = WALLET_FAMILIES.filter((family) => supports(request, family));
  const missing = wallets.filter((family) => !hasInjectedWallet(family));
  const passkey = supports(request, "passkey");
  const busy = Boolean(step.pending);

  function label(key: string, idle: string, working: string) {
    return step.pending === key ? (
      <>
        <LoaderCircle className="animate-spin" aria-hidden="true" /> {working}
      </>
    ) : (
      idle
    );
  }

  if (!providers.length && !wallets.length && !passkey) {
    return (
      <Failure
        error={
          new Error(
            "No single identity can share every requested claim. Return to the application and ask for claims one sign-in source supports.",
          )
        }
      />
    );
  }

  return (
    <Panel icon={<KeyRound />} title="Sign in with">
      <p className="text-muted text-sm">
        Choose one credential. Triad derives a separate account from that provider, wallet or
        passkey and never links credentials together.
      </p>
      {providers.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {providers.map((provider) => (
            <Button
              key={provider}
              variant="outline"
              disabled={busy}
              onClick={() => step.run(provider, () => signInWithProvider(request, provider))}
            >
              {label(
                provider,
                IDENTITY_SOURCE_NAMES[provider],
                `Opening ${IDENTITY_SOURCE_NAMES[provider]}`,
              )}
            </Button>
          ))}
        </div>
      )}
      {wallets.length > 0 && (
        <div className="border-rule grid gap-3 border-t pt-4">
          <span className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">
            Wallet
          </span>
          <div className="grid grid-cols-3 gap-3">
            {wallets.map((family) => (
              <Button
                key={family}
                variant="outline"
                aria-label={`${WALLET_NAMES[family]} wallet`}
                disabled={busy || missing.includes(family)}
                onClick={() => {
                  setSigning(false);
                  return step.run(family, () =>
                    signInWithWallet(request, family, () => setSigning(true)),
                  );
                }}
              >
                {label(family, WALLET_NAMES[family], signing ? "Signing" : "Checking")}
              </Button>
            ))}
          </div>
          {missing.length > 0 && (
            <p className="text-muted text-sm">
              No {disjunction.format(missing.map((family) => WALLET_NAMES[family]))} wallet found in
              this browser.
            </p>
          )}
        </div>
      )}
      {passkey && !passkeys && (
        <p className="border-rule text-muted border-t pt-4 text-sm">
          This browser cannot use passkeys. Open this page in a browser with passkey support to sign
          in with one.
        </p>
      )}
      {passkey && passkeys && (
        <div className="border-rule grid gap-4 border-t pt-4">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => step.run("passkey", () => signInWithPasskey(request))}
          >
            {label("passkey", "Passkey", "Checking passkey")}
          </Button>
          <form
            className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              void step.run("register", () => registerPasskey(request, username));
            }}
          >
            <Field className="grid gap-2">
              <FieldLabel className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">
                New passkey username
              </FieldLabel>
              <Input
                value={username}
                onValueChange={setUsername}
                required
                minLength={3}
                maxLength={24}
                pattern={PASSKEY_USERNAME_PATTERN}
                title="Use 3 to 24 letters, numbers or hyphens, starting with a letter or number."
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="alice"
                className="border-rule bg-ink placeholder:text-muted/60 focus-visible:border-paper min-h-11 border px-3"
              />
            </Field>
            <Button type="submit" variant="outline" disabled={busy}>
              {label("register", "Create passkey account", "Creating passkey")}
            </Button>
          </form>
        </div>
      )}
    </Panel>
  );
}
