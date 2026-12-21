// What the pages of the Accounts app send to the Issuer, done over HTTP. Each helper names the Accounts app
// module that it follows, so a change there shows which helper to change.
import { setTimeout as sleep } from "node:timers/promises";

import type { Authenticator, KeyType } from "authenticator";
import { KEY_TYPES } from "authenticator";
import { passkeyWebAuthnUserId } from "identity/passkey-username";
import type { PrivateKeyAccount } from "viem";

import {
  type Browser,
  accountApi,
  claims,
  field,
  json,
  ledger,
  pkce,
  random,
  send,
  type Stage,
  text,
  type Trace,
} from "./http.ts";

// The Client Application of the Accounts app, from its metadata document (apps/accounts/src/protocol.ts).
async function readAccountsClient(stage: Stage, trace: Trace) {
  const client = await json(await send(`${stage.accounts}/client.json`, {}, trace), "client.json");

  return { id: text(client, "client_id"), scope: text(client, "scope") };
}

const clients = new Map<string, ReturnType<typeof readAccountsClient>>();

function accountsClient(stage: Stage, trace: Trace) {
  let client = clients.get(stage.accounts);
  if (!client) {
    client = readAccountsClient(stage, trace);
    clients.set(stage.accounts, client);
  }

  return client;
}

// A signed-in Triad Account and the token of the Accounts app for it.
export type Account = {
  id: string;
  browser: Browser;
  token?: string;
  deleted?: boolean;
};

// Sign-up with a new passkey (sign-in.ts registerPasskey, passkey-keys.ts createPasskey).
export async function signUpWithPasskey(
  browser: Browser,
  authenticator: Authenticator,
  name: string,
  keyType?: KeyType,
): Promise<Account> {
  const options = await json(
    await browser.call(
      `/api/auth/passkey/generate-register-options?${new URLSearchParams({ context: name })}`,
    ),
    "registration options",
  );
  const params = field(options, "pubKeyCredParams");
  const user = field(options, "user");
  if (!Array.isArray(params) || typeof user !== "object" || user === null) {
    throw new Error(`registration options: ${JSON.stringify(options).slice(0, 300)}`);
  }
  // The key type menu leaves only the chosen algorithm.
  const chosen = keyType
    ? params.filter((param) => field(param, "alg") === KEY_TYPES[keyType])
    : params;
  const response = authenticator.register({
    challenge: text(options, "challenge"),
    rp: { id: text(field(options, "rp"), "id") },
    user: { id: await passkeyWebAuthnUserId(text(user, "name")) },
    pubKeyCredParams: chosen.map((param) => ({ alg: Number(field(param, "alg")) })),
    extensions: field(options, "extensions"),
  });
  await browser.post(
    "/api/auth/passkey/verify-registration",
    { response, createSession: true },
    "passkey registration",
  );
  ledger.made += 1;

  return { id: await signedIn(browser), browser };
}

// Sign-in with a passkey (sign-in.ts signInWithPasskey). It returns the account it signed in to.
export async function signInWithPasskey(browser: Browser, authenticator: Authenticator) {
  const options = await json(
    await browser.call("/api/auth/passkey/generate-authenticate-options"),
    "authentication options",
  );
  const assertion = authenticator.assert({
    challenge: text(options, "challenge"),
    rpId: text(options, "rpId"),
  });
  await browser.post(
    "/api/auth/passkey/verify-authentication",
    { response: { ...assertion, clientExtensionResults: {} } },
    "passkey sign-in",
  );

  return signedIn(browser);
}

// The Sign in With X message of an EVM wallet (wallets/injected.ts siwxMessage).
export function siwxMessage(stage: Stage, address: string, nonce: string): string {
  const issuedAt = new Date();
  const accounts = new URL(stage.accounts);

  return [
    `${accounts.host} wants you to sign in with your Ethereum account:`,
    address,
    "",
    "Sign in to Triad.",
    "",
    `URI: ${accounts.origin}`,
    "Version: 1",
    "Chain ID: 1",
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt.toISOString()}`,
    `Expiration Time: ${new Date(issuedAt.getTime() + 5 * 60_000).toISOString()}`,
  ].join("\n");
}

// Sign-in with an EVM wallet (sign-in.ts signInWithWallet). It returns the account it signed in to.
export async function signInWithWallet(browser: Browser, owner: PrivateKeyAccount) {
  const nonce = text(await browser.post("/api/auth/siwx/nonce", {}, "wallet nonce"), "nonce");
  const message = siwxMessage(browser.stage, owner.address, nonce);
  await browser.post(
    "/api/auth/siwx/verify",
    { message, signature: await owner.signMessage({ message }) },
    "wallet sign-in",
  );

  return signedIn(browser);
}

async function signedIn(browser: Browser): Promise<string> {
  const id = await browser.session();
  if (!id) {
    throw new Error("the issuer has no session after the sign-in");
  }

  return id;
}

export type Authorization = { token: string; consented: boolean; chose: boolean };

// The Accounts app gets a token for the active account (auth.ts signIn and redeem): an authorization code
// with PKCE, after consent and account choice when the issuer asks for them.
export async function accountsToken(
  browser: Browser,
  prompt?: "select_account" | "login",
): Promise<Authorization> {
  const { stage, trace } = browser;
  const client = await accountsClient(stage, trace);
  const redirect = `${stage.accounts}/callback`;
  const { verifier, challenge } = await pkce();
  const state = random();
  const query = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirect,
    resource: `${stage.issuer}/api/account`,
    response_type: "code",
    scope: client.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(prompt ? { prompt } : {}),
  });
  const result = await authorize(browser, `/api/auth/oauth2/authorize?${query}`, client.scope);
  const callback = result.url;
  if (
    callback.origin + callback.pathname !== redirect ||
    callback.searchParams.get("state") !== state
  ) {
    throw new Error(`the authorization ended at ${callback.href.slice(0, 300)}`);
  }
  const token = await json(
    await send(
      `${stage.issuer}/api/auth/oauth2/token`,
      {
        method: "POST",
        headers: { origin: stage.accounts },
        body: new URLSearchParams({
          client_id: client.id,
          redirect_uri: redirect,
          resource: `${stage.issuer}/api/account`,
          grant_type: "authorization_code",
          code: callback.searchParams.get("code") ?? "",
          code_verifier: verifier,
        }),
      },
      trace,
    ),
    "token",
  );

  return { token: text(token, "access_token"), consented: result.consented, chose: result.chose };
}

// Follows an authorization request to its redirect: the account choice continues with the active
// account (sign-in.ts continueAs) and the consent screen approves (consent.ts decide).
export async function authorize(browser: Browser, path: string, scope?: string) {
  let url = await browser.destination(path);
  let consented = false;
  let chose = false;
  if (url.origin === browser.stage.accounts && url.pathname === "/sign-in") {
    chose = true;
    url = new URL(
      text(
        await browser.post(
          "/api/auth/oauth2/continue",
          { selected: true, oauth_query: url.search.slice(1) },
          "account choice",
        ),
        "url",
      ),
    );
  }
  if (url.origin === browser.stage.accounts && url.pathname === "/consent") {
    consented = true;
    const asked = new URLSearchParams(url.search);
    url = new URL(
      text(
        await browser.post(
          "/api/auth/oauth2/consent",
          {
            accept: true,
            scope: scope ?? asked.get("scope") ?? "",
            oauth_query: url.search.slice(1),
          },
          "consent",
        ),
        "url",
      ),
    );
  }

  return { url, consented, chose };
}

// Signs in to the Accounts app and keeps the token on the account.
export async function openAccounts(account: Account): Promise<string> {
  const { token } = await accountsToken(account.browser);
  account.token = token;
  if (claims(token).account_sub === undefined) {
    throw new Error(
      `the token of the Accounts app has no account_sub: ${JSON.stringify(claims(token))}`,
    );
  }

  return token;
}

export function api(account: Account) {
  if (!account.token) {
    throw new Error("the account has no token of the Accounts app");
  }

  return accountApi(account.browser.stage, account.token, account.browser.trace);
}

// Reads a JSON answer of the account API.
export async function apiJson(account: Account, method: string, path: string, body?: unknown) {
  return json(await api(account)(method, path, body), `${method} /api/account${path}`);
}

// Deletes the account with the token of the Accounts app, as the account page does, and checks that the
// issuer ended its session.
export async function deleteAccount(account: Account): Promise<void> {
  const response = await api(account)("DELETE", "");
  if (response.status !== 204) {
    throw new Error(`delete: HTTP ${response.status} ${await response.text()}`);
  }
  account.deleted = true;
  ledger.deleted += 1;
  const left = await account.browser.session();
  if (left === account.id) {
    throw new Error("the issuer session of the deleted account still works");
  }
}

export type DeviceSession = { account: string; token: string };

// The accounts that the browser is signed in to (device-sessions.ts loadSessions). Listing also
// drops the cookie of an account that is gone.
export async function deviceSessions(browser: Browser): Promise<DeviceSession[]> {
  const response = await browser.call("/api/auth/multi-session/list-device-sessions");
  const sessions: unknown = await response.json().catch(() => undefined);
  if (!response.ok || !Array.isArray(sessions)) {
    throw new Error(`device sessions: HTTP ${response.status} ${JSON.stringify(sessions)}`);
  }

  return sessions.map((item) => ({
    account: text(field(item, "user"), "id"),
    token: text(field(item, "session"), "token"),
  }));
}

// After a failed flow: deletes each account that the flow kept, and each account that one of its
// browsers is still signed in to, also one whose sign-up failed after the account was made. The
// stage can refuse every request for a moment, so each account gets three tries.
export async function cleanUp(accounts: Account[], browsers: Browser[]): Promise<void> {
  const left = new Map<string, Account>();
  for (const account of accounts) {
    if (!account.deleted) {
      left.set(account.id, account);
    }
  }
  for (const browser of browsers) {
    for (const { account } of await deviceSessions(browser).catch(() => [])) {
      if (!left.has(account) && !accounts.some(({ id, deleted }) => id === account && deleted)) {
        left.set(account, { id: account, browser });
      }
    }
  }
  for (const account of left.values()) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        if (!account.token) {
          const session = (await deviceSessions(account.browser)).find(
            ({ account: id }) => id === account.id,
          );
          if (!session) {
            throw new Error("no browser of the flow is signed in to it");
          }
          await account.browser.post("/api/auth/multi-session/set-active", {
            sessionToken: session.token,
          });
          await openAccounts(account);
        }
        await deleteAccount(account);
        console.log(`cleanup: deleted ${account.id}`);
        break;
      } catch (error) {
        // A refused token goes, so the next try gets a new one from the session.
        account.token = undefined;
        console.log(
          `cleanup: ${account.id}, try ${attempt}: ${error instanceof Error ? error.message : String(error)}`,
        );
        if (attempt < 3) {
          await sleep(3_000);
        }
      }
    }
  }
}
