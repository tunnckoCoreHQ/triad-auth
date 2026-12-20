// Usage: CHROMIUM=<path> node packages/verify/src/run.ts <issuer origin> <Accounts origin> <output folder>
// Proves that a deployed stage works end to end. It deletes every account it makes and saves a
// screenshot of each step. report.md tells what passed and what failed. Any failed step fails the
// run.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { type Browser, launch } from "puppeteer-core";

import { deleteSignedInAccounts } from "./flows.ts";
import { type Failure, ledger, Suite } from "./harness.ts";
import { account } from "./suites/account.ts";
import { keySource } from "./suites/key-source.ts";
import { keyTypes } from "./suites/key-types.ts";
import { pages } from "./suites/pages.ts";
import { renew } from "./suites/renew.ts";
import { sessions } from "./suites/sessions.ts";
import { severalAccounts } from "./suites/several-accounts.ts";
import { webmcp } from "./suites/webmcp.ts";

const proofs = [
  [
    pages,
    "pages.ts",
    "The site, docs and legal pages load on a phone and a desktop. The issuer serves no interactive pages.",
  ],
  [
    account,
    "account.ts",
    "A passkey account signs up through Accounts and approves consent. Its wallet turns on, and a second app gets a signature and a receipt that verify. A second passkey and an EVM wallet attach and are removed. A CLI is approved by device code. The account deletes.",
  ],
  [
    keySource,
    "key-source.ts",
    "A Key Identity Source signs in, Accounts gets a token for it, and the account deletes.",
  ],
  [
    keyTypes,
    "key-types.ts",
    "The key type menu makes ML-DSA-65, ML-DSA-44, ML-DSA-87 and P-256 passkeys.",
  ],
  [
    sessions,
    "sessions.ts",
    "One account signs in to five browsers. It ends two chosen sessions, then all the others.",
  ],
  [
    severalAccounts,
    "several-accounts.ts",
    "Several accounts sign up in one browser, switch, sign out and delete.",
  ],
  [renew, "renew.ts", "An expired access token renews in the background."],
  [
    webmcp,
    "webmcp.ts",
    "An agent uses only the WebMCP tools to sign up, manage passkeys and wallets, and delete the account.",
  ],
] as const;

const [issuer, accounts, folder] = process.argv.slice(2);
if (!issuer || !accounts || !folder || !process.env.CHROMIUM) {
  throw new Error(
    "Usage: CHROMIUM=<path> node packages/verify/src/run.ts <issuer> <accounts> <output>",
  );
}
const stage = { issuer: new URL(issuer).origin, accounts: new URL(accounts).origin };
const output = resolve(folder);
const started = Date.now();
const seconds = (since: number) => `${Math.round((Date.now() - since) / 1_000)} s`;

const browser = await launch({
  executablePath: process.env.CHROMIUM,
  // Ubuntu 24.04 does not let Chromium build its sandbox without root.
  args: ["--no-sandbox"],
});
const version = await browser.version();
console.log(`${version} against ${stage.issuer} and ${stage.accounts}`);

const rows: string[] = [];
const failures: string[] = [];
const sheets: string[] = [];
let steps = 0;
let views = 0;
for (const [run, file, proof] of proofs) {
  const context = await browser.createBrowserContext();
  const suite = new Suite(run.name, stage, context, `${output}/shots`);
  const suiteStarted = Date.now();
  try {
    await run(suite);
  } catch (error) {
    console.log(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
    await deleteSignedInAccounts(context, stage);
  }
  await context.close();
  steps += suite.steps;
  views += suite.shots.length;
  rows.push(
    `| ${suite.failure ? "❌" : "✅"} | ${proof} | ${suite.steps} | ${seconds(suiteStarted)} |`,
  );
  if (suite.failure) {
    failures.push(explain(suite.name, file, suite.failure));
  }
  if (suite.shots.length) {
    await contactSheet(browser, suite, `${output}/shots/${suite.name}.jpg`);
    sheets.push(
      `**${suite.name}**`,
      "",
      `![Each step of ${suite.name}](shots/${suite.name}.jpg)`,
      "",
    );
  }
}
await browser.close();

const host = new URL(stage.issuer).host;
const limits = ledger.limited
  ? ` (${[...new Set(ledger.limitedRequests)].map((request) => `\`${request}\``).join(", ")})`
  : "";
const summary = `${version} · ${steps} steps · ${views} screenshots of screens on a phone and a desktop · ${seconds(started)} · ${ledger.made} accounts made, ${ledger.deleted} deleted · ${ledger.limited} rate-limited responses${limits}`;
writeFileSync(
  `${output}/report.md`,
  [
    failures.length
      ? `### ❌ Live verification failed on ${host}`
      : `### ✅ Live verification passed on ${host}`,
    "",
    summary,
    "",
    ...failures,
    "| | Proof | Steps | Time |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "<details><summary>Screenshots of the screens</summary>",
    "",
    ...sheets,
    "</details>",
    "",
    "The `verify` artifact of the job has every screenshot.",
    "",
  ].join("\n"),
);
console.log(failures.length ? "FAILED" : "PASS");
process.exitCode = failures.length ? 1 : 0;

// What failed, what the page showed and where to look, for whoever fixes it.
function explain(name: string, file: string, failure: Failure): string {
  const pageError = failure.pageErrors[0];
  const status = /HTTP (\d{3})/.exec(failure.error)?.[1];
  let hint = "Do the step by hand on the stage and compare with the screenshot.";
  if (pageError) {
    hint = "The page threw an error. Fix it first; the step may pass once it is gone.";
  } else if (ledger.limited > 0) {
    hint = `The issuer rate-limited ${[...new Set(ledger.limitedRequests)].join(", ")}. Check the limits in apps/site/src/better-auth/configuration.ts and the pacing in packages/verify/src/harness.ts.`;
  } else if (status) {
    hint = `The issuer answered HTTP ${status}. Find that request in the issuer logs of the stage.`;
  } else if (/signature|receipt|envelope/i.test(failure.error)) {
    hint =
      "The wallet result does not verify. Compare the Signing Envelope and the receipt claims with apps/site/src/better-auth/wallet.";
  } else if (failure.error.startsWith("waited")) {
    hint =
      "Accounts never reached the state that the step waits for. If a label, a route or a flow changed on purpose, change the step to match.";
  }

  return [
    `**${name}** failed at “${failure.step}”. The step is in \`packages/verify/src/suites/${file}\`.`,
    "",
    "```text",
    `error: ${failure.error.slice(0, 600)}`,
    `page: ${failure.url.slice(0, 200)}`,
    `alert: ${failure.alerts.slice(0, 400) || "none"}`,
    `shows: ${failure.text}`,
    `page errors: ${failure.pageErrors.join("; ").slice(0, 400) || "none"}`,
    "```",
    "",
    `Hint: ${hint}`,
    "",
    ...(failure.screenshot ? [`![${failure.step}](shots/${name}/${failure.screenshot})`, ""] : []),
  ].join("\n");
}

// One image with every step of the suite, so the report shows each proof without a link.
async function contactSheet(browser: Browser, suite: Suite, path: `${string}.jpg`): Promise<void> {
  const cells = suite.shots.map(
    ([label, shot], index) =>
      `<figure><img src="${suite.name}/${shot}"><figcaption>${index + 1}. ${label}</figcaption></figure>`,
  );
  const html = `${output}/shots/${suite.name}.html`;
  writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><style>
      body { margin: 0; padding: 12px; font: 14px system-ui; background: #fff;
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
      figure { margin: 0; }
      img { width: 100%; height: 420px; object-fit: contain; background: #eee; }
    </style>${cells.join("")}`,
  );
  const page = await browser.newPage();
  await page.setViewport({ width: 1260, height: 600 });
  await page.goto(`file://${html}`, { waitUntil: "load" });
  await page.screenshot({ path, fullPage: true, quality: 80 });
  await page.close();
}
