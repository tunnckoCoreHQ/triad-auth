// Usage: CHROMIUM=<path> node packages/verify/src/screens.ts <Issuer origin> <Accounts app origin> <output folder>
// Screenshots each screen of the site and the Accounts app on a phone and on a desktop, for review. It
// proves nothing that the gate does not: run.ts is the check that decides a merge. The accounts
// are made over HTTP and their cookies go to Chromium, so no passkey prompt is needed. report.md
// shows every screen; any screen that does not load fails the run.
// oxlint-disable unicorn/prefer-dom-node-text-content -- The checks read the text that a person sees, which only innerText gives.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { createAuthenticator } from "authenticator";
import {
  type Browser as Chromium,
  type BrowserContext,
  launch,
  type Page,
  type Viewport,
} from "puppeteer-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import {
  api,
  apiJson,
  openAccounts,
  signInWithPasskey,
  signInWithWallet,
  signUpWithPasskey,
  siwxMessage,
} from "./accounts.ts";
import { enableWallet, walletApp } from "./flows/passkeys.ts";
import { check, Flow } from "./harness.ts";
import { type Browser, field, ledger, type Stage, text } from "./http.ts";

const phone: Viewport = {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const desktop: Viewport = { width: 1280, height: 900 };

const [issuer, accounts, folder] = process.argv.slice(2);
if (!issuer || !accounts || !folder || !process.env.CHROMIUM) {
  throw new Error(
    "Usage: CHROMIUM=<path> node packages/verify/src/screens.ts <issuer> <accounts> <output>",
  );
}
const stage: Stage = { issuer: new URL(issuer).origin, accounts: new URL(accounts).origin };
const output = resolve(folder);
const shots = `${output}/shots`;
mkdirSync(shots, { recursive: true });
const started = Date.now();

// Screens in the order of the report, as [group, label, file].
const screens: Array<[string, string, string]> = [];
let failure: { screen: string; error: string; text: string; file: string } | undefined;

const chromium = await launch({
  executablePath: process.env.CHROMIUM,
  // Ubuntu 24.04 does not let Chromium build its sandbox without root.
  args: ["--no-sandbox"],
});
const version = await chromium.version();
console.log(`${version} against ${stage.issuer} and ${stage.accounts}`);
const flow = new Flow("screens", stage);

try {
  await signedOut(await chromium.createBrowserContext());
  await signedIn(await chromium.createBrowserContext());
} catch (error) {
  console.log(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
}
await flow.cleanUp();
await report();
await chromium.close();
process.exitCode = failure ? 1 : 0;

async function signedOut(context: BrowserContext) {
  const page = await open(context);
  for (const path of ["/", "/docs", "/docs/account-api", "/privacy"]) {
    await screen(page, "Site", path, async () => {
      const response = await page.goto(`${stage.issuer}${path}`, { waitUntil: "networkidle2" });
      check(response?.ok(), `HTTP ${response?.status()}`);
    });
  }
  await screen(page, "Accounts app", "the start page", async () => {
    await page.goto(`${stage.accounts}/`, { waitUntil: "networkidle2" });
    await see(page, "Sign in with Triad");
  });
  await screen(page, "Accounts app", "the sign-in page", async () => {
    await press(page, "Sign in with Triad");
    await see(page, "Create passkey account");
  });
  await screen(page, "Accounts app", "the device page", async () => {
    await page.goto(`${stage.accounts}/device`, { waitUntil: "networkidle2" });
    await see(page, "Enter the code");
  });
  await context.close();
}

async function signedIn(context: BrowserContext) {
  const browser = flow.browser();
  const device = createAuthenticator(stage.accounts, [-49], { prf: true });
  const owner = privateKeyToAccount(generatePrivateKey());
  const account = flow.keep(await signUpWithPasskey(browser, device, "gate-screens"));
  await share(browser, context);
  const page = await open(context);

  // The issuer offers the account that the browser is signed in to, then asks for consent.
  await screen(page, "Accounts app", "the account choice", async () => {
    await page.goto(`${stage.accounts}/`, { waitUntil: "networkidle2" });
    await press(page, "Sign in with Triad");
    await see(page, "Signed-in accounts");
  });
  await screen(page, "Accounts app", "the consent screen", async () => {
    await press(page, "Continue");
    await see(page, "Approve");
  });
  await screen(page, "Accounts app", "the overview", async () => {
    await press(page, "Approve");
    await see(page, "Delete account");
  });

  // The account gets a wallet passkey, an EVM wallet and a second session, so its pages have rows.
  await openAccounts(account);
  const passkeys = field(await apiJson(account, "GET", "/passkeys"), "passkeys");
  await enableWallet(
    account,
    device,
    text(Array.isArray(passkeys) ? passkeys[0] : undefined, "id"),
  );
  const { nonce } = await apiJson(account, "POST", "/wallets/nonce");
  const message = siwxMessage(stage, owner.address, String(nonce));
  const attached = await api(account)("POST", "/wallets", {
    message,
    signature: await owner.signMessage({ message }),
  });
  check(attached.status === 201, `attach wallet: HTTP ${attached.status}`);
  await signInWithPasskey(flow.browser(), device);

  for (const [path, label, wanted] of [
    ["/passkeys", "the passkeys page", "Attach passkey"],
    ["/wallets", "the wallets page", "Attach wallet"],
    ["/sessions", "the sessions page", "End all other sessions"],
    ["/apps", "the apps page", "Triad Accounts"],
  ] as const) {
    await screen(page, "Accounts app", label, async () => {
      await page.goto(`${stage.accounts}${path}`, { waitUntil: "networkidle2" });
      await see(page, wanted);
    });
  }

  const app = await walletApp(stage, flow.trace);
  await screen(page, "Accounts app", "a wallet request", async () => {
    const request = new URLSearchParams({
      client_id: app.client_id,
      redirect_uri: "https://example.com/callback",
      state: "wallet-state-1234",
      message: "Approve the Field Notes export",
      wallet_profile: "evm",
    });
    await page.goto(`${stage.accounts}/wallet/authorize?${request}`, { waitUntil: "networkidle2" });
    await see(page, "Approve the Field Notes export");
  });

  // A second account in the same browser, so the sign-in page lists both.
  const other = privateKeyToAccount(generatePrivateKey());
  const wallet = flow.keep({ id: await signInWithWallet(browser, other), browser });
  ledger.made += 1;
  await share(browser, context);
  await screen(page, "Accounts app", "the account choice with two signed-in accounts", async () => {
    await page.goto(`${stage.accounts}/sessions`, { waitUntil: "networkidle2" });
    await page.waitForSelector("[aria-label=Account]", { timeout: 30_000 });
    await page.click("[aria-label=Account]");
    await until(page, () => {
      const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((element) =>
        element.textContent.includes("Add account"),
      );
      item?.click();

      return Boolean(item);
    });
    await see(page, "Create passkey account");
  });
  await context.close();
  check(wallet.id !== account.id, "the wallet signed in to the passkey account");
}

// Gives the Chromium context the issuer cookies of the HTTP browser, as if it had signed in.
async function share(browser: Browser, context: BrowserContext) {
  const domain = new URL(stage.issuer).hostname;
  await context.setCookie(
    ...[...browser.cookies].map(([name, value]) => ({
      name,
      value,
      domain,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax" as const,
    })),
  );
}

async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setViewport(phone);
  await page.setCacheEnabled(false);

  return page;
}

// Runs the action that brings a screen up, then screenshots it on a phone and on a desktop.
async function screen(page: Page, group: string, label: string, action: () => Promise<void>) {
  try {
    await action();
  } catch (error) {
    const file = `${String(screens.length + 1).padStart(2, "0")}-FAILED.jpg`;
    await page
      .screenshot({ path: `${shots}/${file}`, quality: 80, fullPage: true })
      .catch(() => undefined);
    failure = {
      screen: label,
      error: error instanceof Error ? error.message : String(error),
      text: (await page.evaluate(() => document.body?.innerText ?? "").catch(() => ""))
        .replaceAll(/\s*\n\s*/g, " | ")
        .slice(0, 400),
      file,
    };
    throw new Error(`${label}: ${failure.error}`, { cause: error });
  }
  console.log(`ok    ${group}: ${label}`);
  const before = page.viewport() ?? phone;
  // Only the size changes: changing the mobile or touch emulation would reload the page and lose
  // its state. The screen grows to the height of the page, so fixed bars sit at its bottom.
  for (const [size, { width, height, deviceScaleFactor }] of [
    ["phone", phone],
    ["desktop", desktop],
  ] as const) {
    const viewport = { ...before, width, height, deviceScaleFactor: deviceScaleFactor ?? 1 };
    await page.setViewport(viewport);
    await sleep(300);
    const full = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewport({ ...viewport, height: Math.min(Math.max(height, full), 6_000) });
    await sleep(300);
    const file = `${String(screens.length + 1).padStart(2, "0")}-${`${label} ${size}`.replaceAll(/\W+/g, "-")}.jpg`;
    await page.screenshot({ path: `${shots}/${file}`, quality: 80 });
    screens.push([group, `${label} on a ${size}`, file]);
  }
  await page.setViewport(before);
}

// Polls from Node, so a page that navigates between two checks cannot end or hang the wait.
async function until(page: Page, test: (wanted: string) => boolean, wanted = "") {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (await page.evaluate(test, wanted).catch(() => false)) {
      return;
    }
    await sleep(150);
  }
  throw new Error(`waited 30 s for ${String(test).slice(0, 160)} ${wanted}`);
}

function see(page: Page, wanted: string) {
  return until(
    page,
    (text: string) => document.body.innerText.toLowerCase().includes(text),
    wanted.toLowerCase(),
  );
}

// Clicks the visible, enabled button or link whose text is `label`.
function press(page: Page, label: string) {
  return until(
    page,
    (wanted: string) => {
      const element = [...document.querySelectorAll<HTMLElement>("button, a")].find(
        (node) =>
          !node.matches(":disabled") &&
          node.offsetParent !== null &&
          node.textContent.trim().toLowerCase() === wanted,
      );
      element?.click();

      return Boolean(element);
    },
    label.toLowerCase(),
  );
}

// One image per group with each screen, so the comment shows them without a click.
async function contactSheet(chromium: Chromium, group: string, cells: Array<[string, string]>) {
  const name = group.toLowerCase().replaceAll(/\W+/g, "-");
  const html = `${shots}/${name}.html`;
  writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><style>
      body { margin: 0; padding: 12px; font: 14px system-ui; background: #fff;
        display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
      figure { margin: 0; }
      img { width: 100%; height: 420px; object-fit: contain; background: #eee; }
    </style>${cells
      .map(
        ([label, file]) => `<figure><img src="${file}"><figcaption>${label}</figcaption></figure>`,
      )
      .join("")}`,
  );
  const page = await chromium.newPage();
  await page.setViewport({ width: 1600, height: 600 });
  await page.goto(`file://${html}`, { waitUntil: "load" });
  await page.screenshot({ path: `${shots}/${name}.jpg`, fullPage: true, quality: 80 });
  await page.close();

  return `shots/${name}.jpg`;
}

async function report() {
  const link = `[${new URL(stage.issuer).host}](${stage.issuer})`;
  const groups = [...new Set(screens.map(([group]) => group))];
  const sheets: string[] = [];
  for (const group of groups) {
    const cells = screens
      .filter(([name]) => name === group)
      .map(([, label, file]): [string, string] => [label, file]);
    sheets.push(
      `**${group}**`,
      "",
      `![The ${group} screens](${await contactSheet(chromium, group, cells)})`,
      "",
    );
  }
  writeFileSync(
    `${output}/report.md`,
    [
      failure ? `### ❌ Screens failed on ${link}` : `### 📸 Screens on ${link}`,
      "",
      `- ${version}`,
      `- ${screens.length} screenshots on a phone and a desktop in ${Math.round((Date.now() - started) / 1_000)} s`,
      `- ${ledger.made} accounts made, ${ledger.deleted} deleted`,
      "",
      "Informational: the `verify` check decides the merge.",
      "",
      ...(failure
        ? [
            `**${failure.screen}** did not load. The screen is in \`packages/verify/src/screens.ts\`.`,
            "",
            "```text",
            `error: ${failure.error.slice(0, 600)}`,
            `shows: ${failure.text}`,
            "```",
            "",
            `![${failure.screen}](shots/${failure.file})`,
            "",
          ]
        : []),
      `<details><summary>Screenshots of ${screens.length / 2} screens</summary>`,
      "",
      ...sheets,
      "</details>",
      "",
      "The `verify-ui` artifact of the job has every screenshot.",
      "",
    ].join("\n"),
  );
}
