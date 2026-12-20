import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { createRemoteJWKSet, jwtVerify } from "jose";
import { isAddress, isHex, verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import {
  approve,
  type Client,
  deleteAccount,
  installWallet,
  registerClient,
  signUp,
} from "../flows.ts";
import { desktop, pace, phone, type Stage, type Suite, type Tab } from "../harness.ts";

const callback = "https://example.com/callback";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

// One passkey account from sign-up to deletion: its wallet, a second passkey, an EVM wallet and a CLI.
export async function account(suite: Suite): Promise<void> {
  const { stage } = suite;
  const tab = await suite.tab(phone);
  const first = await tab.authenticator();
  const owner = privateKeyToAccount(generatePrivateKey());
  await installWallet(tab, owner);

  await suite.step(tab, "a passkey account signs up through Accounts", async () => {
    await signUp(tab, stage, "gate-account");
    await tab.at("/consent");
    await tab.see("Approve");
  });
  await suite.step(tab, "the account approves consent", () => approve(tab));

  await suite.step(tab, "the passkey wallet turns on", async () => {
    await tab.section("/passkeys");
    await tab.press("Enable wallet on");
    // A passkey with a wallet links to it.
    await tab.untilIn(40_000, () => document.querySelector('main li a[href^="/wallets/"]'));
  });

  await suite.step(tab, "a second app gets a valid wallet signature and receipt", async () => {
    const app = await registerClient(stage, {
      client_name: "Field Notes",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    });
    const message = "Approve the Field Notes export";
    const request = new URLSearchParams({
      client_id: app.client_id,
      redirect_uri: callback,
      state: "wallet-state-1234",
      message,
      wallet_profile: "evm",
    });
    await tab.goto(`${stage.accounts}/wallet/authorize?${request}`);
    await tab.see(message);
    await tab.press("Authorize and sign");
    await tab.until(() => location.host === "example.com");
    const checked = await checkWalletResult(stage, app, new URL(tab.page.url()), message);
    await showResult(tab, "Field Notes got a wallet signature from Triad", checked);
  });

  await suite.step(tab, "a second passkey attaches", async () => {
    await tab.goto(`${stage.accounts}/`);
    await tab.see("Delete account");
    await tab.authenticator("usb");
    await tab.removeAuthenticator(first);
    await tab.section("/passkeys");
    await tab.page.waitForSelector("main input", { timeout: 15_000 });
    await tab.page.type("main input", "Work key");
    await tab.press("Attach passkey");
    await tab.until(() => document.querySelector("main")?.textContent.includes("Work key"));
  });

  await suite.step(tab, "an EVM wallet attaches", async () => {
    await tab.section("/wallets");
    await tab.press("Attach wallet");
    const evm = await tab.element(() =>
      [...document.querySelectorAll("[role=menuitem]")].find((item) =>
        item.textContent.startsWith("EVM"),
      ),
    );
    await evm.click();
    await tab.until(
      (address: string) =>
        document.querySelector("main")?.innerHTML.toLowerCase().includes(address.toLowerCase()),
      owner.address,
    );
    const signed = await tab.page.evaluate(() => window.lastMessage ?? "");
    if (!signed.startsWith(`${new URL(stage.accounts).host} wants you to sign in`)) {
      throw new Error(`the wallet signed for ${signed.split("\n")[0]}`);
    }
  });

  await suite.step(tab, "a CLI is approved by device code", () => approveCli(stage, tab));

  await suite.step(tab, "the second passkey and the EVM wallet are removed", async () => {
    await tab.page.setViewport(desktop);
    await tab.goto(`${stage.accounts}/`);
    await tab.see("Delete account");
    await tab.section("/passkeys");
    await tab.press("Remove passkey Work key");
    await tab.see("This passkey can no longer sign in");
    await tab.press("Remove passkey", "[role=alertdialog]");
    await tab.until(() => !document.querySelector("main")?.textContent.includes("Work key"));
    await tab.section("/wallets");
    await tab.press("Remove wallet");
    await tab.press("Remove wallet", "[role=alertdialog]");
    await tab.until(
      (address: string) =>
        !document.querySelector("main")?.innerHTML.toLowerCase().includes(address.toLowerCase()),
      owner.address,
    );
  });

  await suite.step(tab, "the account deletes", async () => {
    await tab.section("/");
    await deleteAccount(tab);
  });
}

// Checks the wallet signature and the receipt that the issuer signed for it.
// The callback of the second app is a placeholder domain, so its page proves nothing. The step
// replaces it with what the app received and what the gate checked, for the screenshot.
async function showResult(tab: Tab, title: string, rows: Array<[string, string]>) {
  await tab.page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 48px; font: 18px/1.5 system-ui; background: #0b0b0b; color: #f4f4f4; }
    h1 { font-size: 28px; margin: 0 0 24px; }
    dl { display: grid; grid-template-columns: 220px 1fr; gap: 12px 24px; margin: 0; }
    dt { color: #9a9a9a; }
    dd { margin: 0; font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
  </style><h1></h1><dl></dl>`);
  await tab.page.evaluate(
    (heading: string, entries: Array<[string, string]>) => {
      const list = document.querySelector("dl");
      const title = document.querySelector("h1");
      if (!list || !title) {
        return;
      }
      title.textContent = heading;
      for (const [term, detail] of entries) {
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = term;
        dd.textContent = detail;
        list.append(dt, dd);
      }
    },
    title,
    rows,
  );
}

// Checks the signature and the receipt that the app received, and returns what it checked.
async function checkWalletResult(
  stage: Stage,
  app: Client,
  url: URL,
  message: string,
): Promise<Array<[string, string]>> {
  const values = new URLSearchParams(url.hash.slice(1));
  const value = (name: string) => {
    const found = values.get(name);
    if (!found) {
      throw new Error(`no ${name} in ${url.href.slice(0, 300)}`);
    }

    return found;
  };
  if (value("state") !== "wallet-state-1234") {
    throw new Error(`state ${value("state")}`);
  }
  const address = value("triad_address");
  const signature = value("triad_signature");
  const envelope = Buffer.from(value("triad_message"), "base64url").toString("utf-8");
  const signed: unknown = JSON.parse(envelope.split("\n")[1] ?? "null");
  const expected = { client_id: app.client_id, request_id: value("triad_request_id"), message };
  for (const [key, wanted] of Object.entries(expected)) {
    if (typeof signed !== "object" || signed === null || Reflect.get(signed, key) !== wanted) {
      throw new Error(`the signed envelope has no ${key} ${wanted}: ${envelope}`);
    }
  }
  if (
    !isAddress(address) ||
    !isHex(signature) ||
    !(await verifyMessage({ address, message: envelope, signature }))
  ) {
    throw new Error(`the signature of ${address} does not verify`);
  }

  const keys = createRemoteJWKSet(new URL(`${stage.issuer}/api/auth/jwks`));
  const { payload } = await jwtVerify(value("triad_receipt"), keys, { audience: app.client_id });
  const receipt = payload.triad_wallet_authorization;
  const bound = {
    address,
    request_id: value("triad_request_id"),
    signing_envelope_sha256: sha256(envelope),
    wallet_signature_sha256: sha256(signature),
  };
  for (const [key, wanted] of Object.entries(bound)) {
    if (typeof receipt !== "object" || receipt === null || Reflect.get(receipt, key) !== wanted) {
      throw new Error(`the receipt does not bind ${key}: ${JSON.stringify(payload)}`);
    }
  }

  return [
    ["App", `${app.client_id} (Field Notes)`],
    ["State", value("state")],
    ["Message", message],
    ["Address", address],
    ["Signature", `${signature.slice(0, 20)}…${signature.slice(-8)}`],
    ["Signature check", "✅ The signature of the signed envelope verifies against the address."],
    ["Receipt", `✅ Signed with the issuer's JWKS, for audience ${app.client_id}.`],
    ["Receipt binds", "✅ The address, the request, the signed envelope and the signature."],
    ["Expires", payload.exp ? new Date(payload.exp * 1_000).toISOString() : "never"],
  ];
}

async function approveCli(stage: Stage, tab: Tab) {
  const resource = `${stage.issuer}/api/account`;
  const cli = await registerClient(stage, {
    client_name: "Release CLI",
    redirect_uris: [callback],
    token_endpoint_auth_method: "none",
    grant_types: ["urn:ietf:params:oauth:grant-type:device_code"],
    scope: "sessions:read",
  });
  const form = async (path: string, body: Record<string, string>) => {
    const response = await fetch(`${stage.issuer}/api/auth${path}`, {
      method: "POST",
      body: new URLSearchParams({ client_id: cli.client_id, ...body }),
    });
    const json: unknown = await response.json();
    if (!response.ok || typeof json !== "object" || json === null) {
      throw new Error(`${path}: HTTP ${response.status} ${JSON.stringify(json)}`);
    }

    return (name: string) => String(Reflect.get(json, name) ?? "");
  };

  const code = await form("/device/code", { scope: "sessions:read", resource });
  if (!code("verification_uri").startsWith(`${stage.accounts}/device`)) {
    throw new Error(`verification URI ${code("verification_uri")}`);
  }
  await tab.page.setViewport(phone);
  await tab.goto(
    code("verification_uri_complete") ||
      `${code("verification_uri")}?user_code=${code("user_code")}`,
  );
  await tab.until(() => ["/consent", "/sign-in"].includes(location.pathname));
  if (new URL(tab.page.url()).pathname === "/sign-in") {
    await pace("signIn");
    await tab.press("Passkey");
    await tab.at("/consent");
  }
  await tab.see("Release CLI");
  await tab.press("Approve");
  await tab.until(() => location.href.includes("status=approved"));

  await sleep(Number(code("interval") || 5) * 1_000);
  const token = await form("/oauth2/token", {
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    device_code: code("device_code"),
    resource,
  });
  const call = async (path: string) =>
    (
      await fetch(`${resource}${path}`, {
        headers: { authorization: `Bearer ${token("access_token")}` },
      })
    ).status;
  const [sessions, apps] = [await call("/sessions"), await call("/apps")];
  if (sessions !== 200 || apps !== 403) {
    throw new Error(`with sessions:read the CLI got sessions ${sessions} and apps ${apps}`);
  }
}
