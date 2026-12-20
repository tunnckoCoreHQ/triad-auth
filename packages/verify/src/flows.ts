import type { BrowserContext } from "puppeteer-core";
import { isHex, type PrivateKeyAccount } from "viem";

import { field, ledger, pace, type Stage, type Tab } from "./harness.ts";

declare global {
  interface Window {
    walletSign(message: string): Promise<string>;
    ethereum?: { request(call: { method: string; params?: string[] }): Promise<unknown> };
    lastMessage?: string;
  }
}

export type Client = { client_id: string };
export type ClientMetadata = {
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: "none";
  grant_types?: string[];
  scope?: string;
};

export async function signUp(tab: Tab, stage: Stage, name: string): Promise<void> {
  await tab.goto(`${stage.accounts}/`);
  await tab.press("Sign in with Triad");
  await tab.at("/sign-in");
  await createPasskeyAccount(tab, name);
}

// On the sign-in page: makes a passkey on the tab's authenticator and an account from it.
export async function createPasskeyAccount(tab: Tab, name: string): Promise<void> {
  await tab.see("Create passkey account");
  await pace("signUp");
  await tab.page.type("input[pattern]", name);
  await tab.press("Create passkey account");
  await tab.until(() => location.pathname !== "/sign-in");
  ledger.made += 1;
}

// Approves the consent screen when Accounts shows one, then waits for the account.
export async function approve(tab: Tab): Promise<void> {
  await tab.until(() => ["/consent", "/"].includes(location.pathname));
  if (new URL(tab.page.url()).pathname === "/consent") {
    await tab.see("Approve");
    await tab.press("Approve");
  }
  await tab.at("/");
  await tab.see("Delete account");
}

// On the account overview: deletes the account.
export async function deleteAccount(tab: Tab): Promise<void> {
  await tab.press("Delete account");
  await tab.page.waitForSelector("[role=alertdialog]", { visible: true, timeout: 10_000 });
  await tab.press("Delete account", "[role=alertdialog]");
  await tab.see("Sign in with Triad");
  ledger.deleted += 1;
}

export async function registerClient(stage: Stage, metadata: ClientMetadata): Promise<Client> {
  await pace("client");
  const response = await fetch(`${stage.issuer}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(metadata),
  });
  const body: unknown = await response.json();
  const id = field(body, "client_id");
  if (!response.ok || typeof id !== "string") {
    throw new Error(`client registration: HTTP ${response.status} ${JSON.stringify(body)}`);
  }

  return { client_id: id };
}

// Gives the tab an injected EVM wallet that `owner` signs for.
export async function installWallet(tab: Tab, owner: PrivateKeyAccount): Promise<void> {
  await tab.page.exposeFunction("walletSign", (message: string) => {
    if (!isHex(message)) {
      throw new Error(`not hex: ${message}`);
    }

    return owner.signMessage({ message: { raw: message } });
  });
  await tab.page.evaluateOnNewDocument((address: string) => {
    window.ethereum = {
      request: async ({ method, params = [] }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") {
          return [address];
        }
        if (method === "eth_chainId") {
          return "0x1";
        }
        if (method === "personal_sign") {
          const message = params[0] ?? "";
          window.lastMessage = message;
          const bytes = new TextEncoder().encode(message);
          const hex = message.startsWith("0x")
            ? message
            : `0x${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;

          return window.walletSign(hex);
        }
        throw new Error(`Unsupported ${method}`);
      },
    };
  }, owner.address);
}

// After a failed step: deletes every account that the tabs of the context signed in to. Accounts
// keeps a token for each of them.
export async function deleteSignedInAccounts(context: BrowserContext, stage: Stage) {
  const tokens = new Set<string>();
  for (const page of await context.pages()) {
    // The tokens live in the storage of Accounts, which a tab on another origin cannot read.
    if (!page.url().startsWith(stage.accounts)) {
      await page.goto(`${stage.accounts}/client.json`).catch(() => undefined);
    }
    const found = await page
      .evaluate(() =>
        Object.keys(sessionStorage)
          .filter((key) => key === "triad.access" || key.startsWith("triad.access."))
          .map((key) => sessionStorage.getItem(key) ?? ""),
      )
      .catch(() => []);
    for (const token of found) {
      if (token) {
        tokens.add(token);
      }
    }
  }
  for (const token of tokens) {
    const response = await fetch(`${stage.issuer}/api/account`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    }).catch((error: unknown) => error);
    if (response instanceof Response && response.ok) {
      ledger.deleted += 1;
    }
    console.log(
      `cleanup: DELETE /api/account ${response instanceof Response ? response.status : String(response)}`,
    );
  }
}
