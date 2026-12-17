import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { createFileRoute } from "@tanstack/react-router";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { walletProfile } from "wallets/profiles";

import { LongId } from "../../components/long-id";
import { Failure, Loading, Screen, useStep } from "../../components/screen";
import { Button } from "../../components/ui/button";
import { IssuerError } from "../../issuer";
import {
  authorizeWallet,
  inspectWalletRequest,
  readWalletRequest,
  type WalletInspection,
  type WalletPasskey,
} from "../../wallet-authorization";

export const Route = createFileRoute("/wallet/authorize")({ component: WalletAuthorization });

type State =
  | { name: "loading" }
  | { name: "signed-out" }
  | { name: "error"; error: unknown }
  | { name: "ready"; inspection: WalletInspection };

function WalletAuthorization() {
  const [body] = useState(() => readWalletRequest(location.search));
  const [state, setState] = useState<State>({ name: "loading" });

  async function inspect() {
    setState({ name: "loading" });
    try {
      setState({ name: "ready", inspection: await inspectWalletRequest(body) });
    } catch (cause) {
      setState(
        cause instanceof IssuerError && cause.status === 401
          ? { name: "signed-out" }
          : { name: "error", error: cause },
      );
    }
  }

  useEffect(() => {
    void inspect();
  }, []);

  return (
    <Screen
      eyebrow="Wallet request"
      title="Authorize"
      accent="wallet."
      lede="An app asks you to sign a message with the wallet of one of your passkeys."
    >
      {state.name === "loading" && <Loading>Checking the wallet request…</Loading>}
      {state.name === "signed-out" && (
        <section className="border-rule bg-surface grid gap-4 border p-4 sm:p-6">
          <p>Sign in to Triad first. The wallet request continues after you sign in.</p>
          <Button asChild>
            <a
              href={`/sign-in?${new URLSearchParams({ return_to: `${location.pathname}${location.search}` })}`}
            >
              Continue to sign in
            </a>
          </Button>
        </section>
      )}
      {state.name === "error" && (
        <Failure error={state.error}>
          <Button variant="outline" onClick={inspect}>
            Try again
          </Button>
        </Failure>
      )}
      {state.name === "ready" && <Review body={body} inspection={state.inspection} />}
    </Screen>
  );
}

function Entry({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1 sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-4">
      <dt className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">{term}</dt>
      <dd className="font-mono text-sm">{children}</dd>
    </div>
  );
}

function added(value: WalletPasskey["createdAt"]) {
  if (value === null) {
    return "date unavailable";
  }

  const date = new Date(typeof value === "number" && value < 10_000_000_000 ? value * 1000 : value);
  return Number.isNaN(date.getTime())
    ? "date unavailable"
    : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

function Review({
  body,
  inspection,
}: {
  body: Record<string, unknown>;
  inspection: WalletInspection;
}) {
  const { client, request, passkeys } = inspection;
  const [credential, setCredential] = useState(passkeys[0]?.id ?? "");
  const step = useStep();
  const supported = browserSupportsWebAuthn();
  const busy = Boolean(step.pending);

  return (
    <>
      <section className="border-rule bg-surface grid gap-5 border p-4 sm:p-6">
        <h2 className="text-lg font-bold">{client.name} asks to sign</h2>
        <div className="grid gap-2">
          <span className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">
            Message
          </span>
          <pre className="border-rule bg-ink max-h-64 overflow-auto border p-3 font-mono text-sm whitespace-pre-wrap">
            {request.message}
          </pre>
        </div>
        <p>
          <span className="font-semibold">{walletProfile(request.walletProfile).label} wallet</span>
          <span className="text-muted">
            {" "}
            — number {request.accountIndex},{" "}
            {request.namespace === "client"
              ? `only for ${client.name}`
              : "the one that all your apps share"}
          </span>
        </p>
        <details className="text-sm">
          <summary className="text-muted hover:text-paper cursor-pointer">Details</summary>
          <dl className="mt-4 grid gap-4 sm:gap-3">
            <Entry term="Client ID">
              <LongId value={client.id} label="client ID" />
            </Entry>
            <Entry term="Namespace">
              {request.namespace} · {inspection.identitySource}
            </Entry>
            <Entry term="Namespace subject">
              <LongId value={request.namespaceSubject} label="namespace subject" />
            </Entry>
            {request.chainId !== undefined && <Entry term="Chain ID">{request.chainId}</Entry>}
            <Entry term="Derivation path">{request.derivationPath}</Entry>
          </dl>
        </details>
      </section>

      <section className="border-rule bg-surface grid gap-4 border p-4 sm:p-6">
        <h2 className="text-lg font-bold">Sign with</h2>
        {passkeys.length ? (
          <RadioGroup
            value={credential}
            onValueChange={(value) => setCredential(String(value))}
            className="grid gap-2"
          >
            {passkeys.map((passkey) => (
              <label
                key={passkey.id}
                className="border-rule has-[[data-checked]]:border-signal flex cursor-pointer items-center gap-3 border p-3"
              >
                <Radio
                  value={passkey.id}
                  className="border-rule grid size-5 shrink-0 place-items-center rounded-full border"
                >
                  <RadioIndicator className="bg-signal size-2.5 rounded-full" />
                </Radio>
                <span className="grid min-w-0">
                  <span className="font-semibold">{passkey.name}</span>
                  <span className="text-muted text-sm">
                    Added {added(passkey.createdAt)}
                    {!passkey.backedUp && " · Not backed up"}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        ) : (
          <p className="text-muted">
            No passkey of this account has a wallet. Enable one under Passkeys in Triad Accounts,
            then start again from the app.
          </p>
        )}
        {!supported && (
          <p className="text-muted text-sm">
            This browser cannot use passkeys, so it cannot sign this request.
          </p>
        )}
        <p className="text-muted text-sm">
          Your passkey makes the wallet key for this one signature, and nothing stores it. Triad
          receives only the wallet address, the signature and the proof from your passkey.
        </p>
      </section>

      <Failure error={step.error} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          disabled={busy || !credential || !supported}
          data-agent-confirm={`Signs ${client.name}'s message with a wallet derived from your passkey`}
          onClick={() => step.run("approve", () => authorizeWallet(body, request, credential))}
        >
          {step.pending === "approve" && (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          )}
          Authorize and sign
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => step.run("deny", async () => location.assign(inspection.cancelUri))}
        >
          Deny request
        </Button>
      </div>
    </>
  );
}
