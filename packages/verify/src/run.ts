// Usage: node packages/verify/src/run.ts <Issuer origin> <Accounts app origin> <output folder>
// Proves over HTTP that a deployed stage works end to end, with the requests that the pages of
// the Accounts app, Client Applications, CLIs and agents send. The flows run at the same time. Each deletes
// the accounts it makes. report.md tells what passed and what failed; any failed step fails the run.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { accountApiAndMcp } from "./flows/account-api.ts";
import { keySource } from "./flows/key-source.ts";
import { authorizationCode, deviceCode } from "./flows/oauth.ts";
import { passkeyFlow } from "./flows/passkeys.ts";
import { renew } from "./flows/renew.ts";
import { sessions } from "./flows/sessions.ts";
import { severalAccounts } from "./flows/several-accounts.ts";
import { site } from "./flows/site.ts";
import { walletAttach, walletSignIn } from "./flows/wallets.ts";
import { Flow, type Failure } from "./harness.ts";
import { ledger, type Stage } from "./http.ts";

type Proof = { name: string; file: string; proof: string; run: (flow: Flow) => Promise<void> };

// P-256 and one post-quantum key type. The unit tests cover ML-DSA-44 and ML-DSA-87.
const KEY_TYPES = ["P-256", "ML-DSA-65"] as const;

const proofs: Proof[] = [
  {
    name: "site",
    file: "site.ts",
    proof:
      "The site, docs, legal pages and the Accounts app load. The Issuer serves no interactive screen.",
    run: site,
  },
  ...KEY_TYPES.flatMap((keyType) => [
    {
      name: `passkey ${keyType} with PRF`,
      file: "passkeys.ts",
      proof: `A ${keyType} passkey with PRF signs up and in, gets Wallet Capability, and a Client Application gets a Wallet Authorization Result that verifies. The account deletes.`,
      run: passkeyFlow(keyType, true),
    },
    {
      name: `passkey ${keyType} without PRF`,
      file: "passkeys.ts",
      proof: `A ${keyType} passkey without PRF signs up and in and gets no Wallet Capability. The account deletes.`,
      run: passkeyFlow(keyType, false),
    },
  ]),
  {
    name: "wallet sign-in",
    file: "wallets.ts",
    proof:
      "An EVM wallet signs in with Sign in With X, keeps its wallet, attaches nothing and deletes.",
    run: walletSignIn,
  },
  {
    name: "wallet attach",
    file: "wallets.ts",
    proof:
      "A passkey account adds an Attached Wallet and an Attached Passkey. Each signs in to it until it is removed.",
    run: walletAttach,
  },
  {
    name: "Key Identity Source",
    file: "key-source.ts",
    proof:
      "A Key Identity Source signs in twice, the Accounts app gets a token for it, and the account deletes.",
    run: keySource,
  },
  {
    name: "authorization code",
    file: "oauth.ts",
    proof:
      "A Client Application gets an ID token by code and PKCE after Consent. A second request skips Consent and needs its verifier.",
    run: authorizationCode,
  },
  {
    name: "device code",
    file: "oauth.ts",
    proof:
      "A CLI gets a token by Device Code after the account approves its Device Request. The token reads Triad Sessions only.",
    run: deviceCode,
  },
  {
    name: "account API and MCP",
    file: "account-api.ts",
    proof:
      "The account API serves the Accounts app and OpenAPI. An agent finds the MCP server, gets Consent and calls its tools within its scopes.",
    run: accountApiAndMcp,
  },
  {
    name: "sessions",
    file: "sessions.ts",
    proof:
      "One account signs in to five browsers. It ends two chosen Triad Sessions, then all the others.",
    run: sessions,
  },
  {
    name: "several accounts",
    file: "several-accounts.ts",
    proof:
      "Two passkey accounts and a wallet account sign in to one browser, switch, sign out and delete.",
    run: severalAccounts,
  },
  {
    name: "token renewal",
    file: "renew.ts",
    proof:
      "A refused access token renews from the Triad Session, with the time of the real sign-in.",
    run: renew,
  },
];

const [issuer, accounts, folder] = process.argv.slice(2);
if (!issuer || !accounts || !folder) {
  throw new Error("Usage: node packages/verify/src/run.ts <issuer> <accounts> <output>");
}
const stage: Stage = { issuer: new URL(issuer).origin, accounts: new URL(accounts).origin };
const output = resolve(folder);
mkdirSync(output, { recursive: true });
const started = Date.now();
const seconds = (since: number) => `${((Date.now() - since) / 1_000).toFixed(1)} s`;
console.log(`Node ${process.version} against ${stage.issuer} and ${stage.accounts}`);

const results = await Promise.all(
  proofs.map(async (proof) => {
    const flow = new Flow(proof.name, stage);
    const flowStarted = Date.now();
    try {
      await proof.run(flow);
    } catch {
      await flow.cleanUp();
    }

    return { proof, flow, time: seconds(flowStarted) };
  }),
);

const failures = results.filter(({ flow }) => flow.failure);
const steps = results.reduce((sum, { flow }) => sum + flow.steps, 0);
const host = new URL(stage.issuer).host;
const limits = ledger.limited
  ? ` (${[...new Set(ledger.limitedRequests)].map((request) => `\`${request}\``).join(", ")})`
  : "";
writeFileSync(
  `${output}/report.md`,
  [
    failures.length
      ? `### ❌ Live verification failed on ${host}`
      : `### ✅ Live verification passed on ${host}`,
    "",
    `Node ${process.version} over HTTP · ${proofs.length} flows at once · ${steps} steps · ${ledger.requests} requests · ${seconds(started)} · ${ledger.made} accounts made, ${ledger.deleted} deleted · ${ledger.limited} rate-limited responses${limits} · ${ledger.unanswered} requests sent again after no answer`,
    "",
    ...failures.flatMap(({ proof, flow }) => (flow.failure ? [explain(proof, flow.failure)] : [])),
    "| | Proof | Steps | Time |",
    "| --- | --- | --- | --- |",
    ...results.map(
      ({ proof, flow, time }) =>
        `| ${flow.failure ? "❌" : "✅"} | ${proof.proof} | ${flow.steps} | ${time} |`,
    ),
    "",
  ].join("\n"),
);
console.log(failures.length ? "FAILED" : "PASS");
process.exitCode = failures.length ? 1 : 0;

// What failed, what the issuer answered last, and where to look, for whoever fixes it.
function explain(proof: Proof, failure: Failure): string {
  const status = /HTTP (\d{3})/.exec(failure.error)?.[1];
  let hint =
    "Run the flow against the stage and compare the requests with what the Accounts app sends.";
  if (status === "429") {
    hint = `The issuer kept rate-limiting ${[...new Set(ledger.limitedRequests)].join(", ")}. Check the limits in apps/site/src/better-auth/configuration.ts.`;
  } else if (status) {
    hint = `The issuer answered HTTP ${status}. Find that request in the issuer logs of the stage.`;
  } else if (/signature|receipt|envelope/i.test(failure.error)) {
    hint =
      "The wallet result does not verify. Compare the Signing Envelope and the receipt claims with apps/site/src/better-auth/wallet.";
  }

  return [
    `**${proof.name}** failed at “${failure.step}”. The step is in \`packages/verify/src/flows/${proof.file}\`.`,
    "",
    "```text",
    `error: ${failure.error.slice(0, 600)}`,
    "last requests:",
    ...failure.trace.map((request) => `  ${request}`),
    "```",
    "",
    `Hint: ${hint}`,
    "",
  ].join("\n");
}
