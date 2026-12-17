import { createFileRoute } from "@tanstack/react-router";
import { isAccountScope } from "identity/account-scopes";
import {
  DISCLOSURE_CLAIMS,
  isDisclosureScope,
  type OptionalDisclosureScope,
} from "identity/disclosures";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { AccountName } from "../components/account-name";
import { AddressSelect } from "../components/address-select";
import { LongId } from "../components/long-id";
import { Failure, Loading, Screen, useStep } from "../components/screen";
import { Button } from "../components/ui/button";
import { decide, loadConsent, type ConsentRequest } from "../consent";
import { PROFILE_TEXT, permissionLines } from "../disclosure-text";
import { inspectOAuthQuery, type OAuthRequest } from "../oauth-query";

export const Route = createFileRoute("/consent")({ component: Consent });

function Consent() {
  const [request] = useState<OAuthRequest | Error>(() => {
    try {
      return inspectOAuthQuery(location.search);
    } catch (cause) {
      return cause instanceof Error ? cause : new Error(String(cause));
    }
  });
  const [consent, setConsent] = useState<ConsentRequest | Error>();
  const [wallet, setWallet] = useState("");

  useEffect(() => {
    if (request instanceof Error) {
      return;
    }
    loadConsent(request)
      .then((loaded) => {
        setConsent(loaded);
        setWallet(loaded.sharedWallet ?? loaded.wallets[0] ?? "");
      })
      .catch((cause: unknown) => {
        setConsent(
          cause instanceof Error ? cause : new Error("This authorization request expired."),
        );
      });
  }, [request]);

  if (request instanceof Error || consent instanceof Error) {
    return (
      <Screen eyebrow="Check the connection" title="Review" accent="access.">
        <Failure error={request instanceof Error ? request : consent}>
          <Button asChild variant="outline">
            <a href="/">Go to Accounts</a>
          </Button>
        </Failure>
        <p className="text-muted text-sm">Return to the application and start again.</p>
      </Screen>
    );
  }
  if (!consent) {
    return (
      <Screen eyebrow="Check the connection" title="Review" accent="access.">
        <Loading>Loading the request…</Loading>
      </Screen>
    );
  }

  return <Review request={request} consent={consent} wallet={wallet} onWallet={setWallet} />;
}

function Review({
  request,
  consent,
  wallet,
  onWallet,
}: {
  request: OAuthRequest;
  consent: ConsentRequest;
  wallet: string;
  onWallet: (address: string) => void;
}) {
  const step = useStep();
  const { name } = consent.client;
  const profile = request.scopes.filter(
    (scope): scope is OptionalDisclosureScope => scope !== "openid" && isDisclosureScope(scope),
  );
  const permissions = request.scopes.filter(isAccountScope);
  const claims = request.scopes.flatMap((scope) =>
    isDisclosureScope(scope) ? DISCLOSURE_CLAIMS[scope] : [],
  );
  const chooseWallet = request.scopes.includes("wallet") && consent.wallets.length > 1;
  const busy = Boolean(step.pending);

  return (
    <Screen
      eyebrow="Check the connection"
      title="Review"
      accent="access."
      lede={`${name} wants to connect to your Triad account. Read what it gets before you approve.`}
    >
      <section className="border-rule bg-surface grid gap-5 border p-4 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <div
            className="bg-signal text-ink grid size-12 shrink-0 place-items-center text-2xl font-black uppercase"
            aria-hidden="true"
          >
            {name.slice(0, 1)}
          </div>
          <div className="grid min-w-0">
            <span className="text-lg font-bold">{name}</span>
            <span className="text-muted">
              <LongId value={consent.client.id} label="client ID" />
            </span>
          </div>
        </div>

        {consent.session && (
          <div className="border-rule grid gap-3 border-t pt-4">
            <h2 className="font-mono text-[0.7rem] tracking-widest uppercase">As your account</h2>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <AccountName session={consent.session} />
              <Button asChild variant="outline">
                <a href={`/sign-in?${request.oauthQuery}`}>Use another</a>
              </Button>
            </div>
          </div>
        )}

        {request.scopes.includes("openid") && (
          <div className="border-rule grid gap-3 border-t pt-4">
            <h2 className="font-mono text-[0.7rem] tracking-widest uppercase">{name} will see</h2>
            <ul className="grid gap-2">
              <li>
                <span className="font-semibold">Your IDs</span>
                <span className="text-muted">
                  {" "}
                  — one only for this app, your Triad account ID and your sign-in source ID
                </span>
              </li>
              {profile.map((scope) => {
                const [label, text] = PROFILE_TEXT[scope];

                return (
                  <li key={scope}>
                    <span className="font-semibold">{label}</span>
                    <span className="text-muted"> — {text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {chooseWallet && (
          <div className="grid gap-2">
            <span className="text-muted text-sm">Wallet to share</span>
            <AddressSelect
              label="Wallet to share"
              confirm={`Changes which wallet address ${name} receives`}
              addresses={consent.wallets}
              value={wallet}
              pending={busy}
              onChange={onWallet}
            />
          </div>
        )}

        {permissions.length > 0 && (
          <div className="border-rule grid gap-3 border-t pt-4">
            <h2 className="font-mono text-[0.7rem] tracking-widest uppercase">{name} can</h2>
            <ul className="grid gap-2">
              {permissionLines(permissions).map(([area, text]) => (
                <li key={area}>
                  <span className="font-semibold">{area}</span>
                  <span className="text-muted"> — {text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="border-rule text-muted grid gap-1 border-t pt-4 text-sm">
          <span>For {request.resources.join(", ")}</span>
          {claims.length > 0 && (
            <details>
              <summary className="cursor-pointer">Claim names</summary>
              <p className="mt-2 font-mono text-xs">{claims.join(" · ")}</p>
            </details>
          )}
        </div>
      </section>

      <Failure error={step.error} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          disabled={busy}
          data-agent-confirm={`Shares the listed claims and permissions with ${name}`}
          onClick={() =>
            step.run("approve", () => decide(request, true, chooseWallet ? wallet : undefined))
          }
        >
          {step.pending === "approve" && (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          )}
          {step.pending === "approve" ? "Approving" : "Approve"}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => step.run("deny", () => decide(request, false))}
        >
          {step.pending === "deny" && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {step.pending === "deny" ? "Cancelling" : "Cancel"}
        </Button>
      </div>
      <p className="text-muted text-sm">
        {name} never receives your sign-in provider’s access token. Triad stores the names of the
        scopes you approve. Shared claims stop working when the tokens expire.
      </p>
    </Screen>
  );
}
