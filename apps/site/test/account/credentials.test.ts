import { base64urlnopad } from "@scure/base";
import { makeSignature } from "better-auth/crypto";
import { decodeJwt } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { signPrfWallet } from "wallets/signatures";

import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import { oauthClient, oauthConsent } from "../../src/better-auth/drizzle-schema";
import type { TriadEnv } from "../../src/better-auth/env";
import { handleWalletBrokerRequest } from "../../src/better-auth/wallet";
import { createWorker } from "../../src/index";
import { createTestDatabase } from "../database";
import { createAuthenticator } from "./authenticator";

const ISSUER = "https://auth.example.com";
const ACCOUNTS = "https://app.auth.example.com";
const RESOURCE = `${ISSUER}/api/account`;
const ACCOUNTS_CLIENT = { id: `${ACCOUNTS}/client.json`, callback: `${ACCOUNTS}/callback` };
const OTHER_CLIENT = {
  id: "https://tools.example.org/client.json",
  callback: "https://tools.example.org/callback",
};
const ALL_SCOPES = [
  "passkeys:read",
  "passkeys:write",
  "wallets:read",
  "wallets:write",
  "sessions:read",
].join(" ");

type Client = typeof ACCOUNTS_CLIENT;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Answers the issuer's only outbound calls: DNS-over-HTTPS and client metadata documents.
function stubNetwork() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === "https://cloudflare-dns.com") {
      const answers = url.searchParams.get("type") === "A" ? [{ type: 1, data: "8.8.8.8" }] : [];

      return Response.json({ Status: 0, Answer: answers });
    }
    const client = [ACCOUNTS_CLIENT, OTHER_CLIENT].find(({ id }) => id === url.href);
    if (client) {
      return Response.json({
        client_id: client.id,
        client_name: client === ACCOUNTS_CLIENT ? "Triad Accounts" : "Tools",
        client_uri: `${new URL(client.id).origin}/`,
        redirect_uris: [client.callback],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: ALL_SCOPES,
      });
    }

    throw new Error(`Unexpected request to ${url.href}`);
  });
}

async function createIssuer() {
  stubNetwork();
  const { binding, database } = await createTestDatabase();
  const env = {
    ASSETS: {} as Fetcher,
    DB: binding,
    AUTH_ORIGIN: ISSUER,
    BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters",
    IDENTIFIER_SECRET: "identifier-secret-with-enough-entropy-1234567890",
    RATE_LIMIT_SECRET: "rate-limit-secret-with-enough-entropy-1234567890",
    ENCRYPTION_SECRETS:
      '{"active":"v1","secrets":{"v1":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"}}',
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    GITHUB_CLIENT_ID: "",
    GITHUB_CLIENT_SECRET: "",
    TWITTER_CLIENT_ID: "",
    TWITTER_CLIENT_SECRET: "",
    AGENTID_CLIENT_ID: "",
    AGENTID_CLIENT_SECRET: "",
  } satisfies TriadEnv;
  const worker = createWorker({
    createTriadConfiguration,
    createTriadAuth,
    handleWalletBroker: handleWalletBrokerRequest,
    fetchAssets: async () => new Response("<!doctype html>"),
  });
  const fetch = (path: string, init?: RequestInit) =>
    worker.fetch(
      new Request(`${ISSUER}${path}`, init) as Parameters<typeof worker.fetch>[0],
      env,
      {} as ExecutionContext,
    );
  const setup = createTriadAuth(env, createTriadConfiguration(env));

  return { env, database, fetch, setup };
}

type Issuer = Awaited<ReturnType<typeof createIssuer>>;

// A Google account signed in on the issuer, as the social callback leaves it.
async function googleAccount(issuer: Issuer, seed = "a") {
  const context = await issuer.setup.$context;
  const accountSub = `acc_${seed.repeat(64)}`;
  await context.internalAdapter.createUser(
    {
      name: accountSub,
      email: `${accountSub}@identity.invalid`,
      emailVerified: false,
      provider: "google",
      providerSub: `pid_google_${seed.repeat(64)}`,
    },
    { method: "google" },
  );
  const { token } = await context.internalAdapter.createSession(accountSub);
  const signed = `${token}.${await makeSignature(token, context.secret)}`;

  return {
    accountSub,
    cookie: `${context.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`,
  };
}

function authorize(
  issuer: Issuer,
  cookie: string,
  client: Client,
  scope: string,
  challenge: string,
) {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.id,
    redirect_uri: client.callback,
    scope,
    resource: RESOURCE,
    state: "state",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });

  return issuer.fetch(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie } });
}

async function issueToken(
  issuer: Issuer,
  cookie: string,
  scope = ALL_SCOPES,
  client = ACCOUNTS_CLIENT,
) {
  const verifier = base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const authorization = await authorize(
    issuer,
    cookie,
    client,
    scope,
    base64urlnopad.encode(new Uint8Array(digest)),
  );
  let callback = new URL(authorization.headers.get("location") ?? "", ISSUER);
  if (callback.pathname === "/consent") {
    const consent = await issuer.fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { origin: ISSUER, "content-type": "application/json", cookie },
      body: JSON.stringify({ accept: true, scope, oauth_query: callback.search.slice(1) }),
    });
    callback = new URL((await consent.json<{ url: string }>()).url);
  }
  const exchange = await issuer.fetch("/api/auth/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.id,
      redirect_uri: client.callback,
      resource: RESOURCE,
      code: callback.searchParams.get("code") ?? "",
      code_verifier: verifier,
    }),
  });
  expect(exchange.status).toBe(200);

  return (await exchange.json<{ access_token: string }>()).access_token;
}

it(
  "grants the passkey and wallet write scopes only to the stage's Accounts client",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const { cookie } = await googleAccount(issuer);

    for (const scope of ["passkeys:read passkeys:write", "wallets:write"]) {
      const refused = await authorize(issuer, cookie, OTHER_CLIENT, scope, "x".repeat(43));
      const location = new URL(refused.headers.get("location") ?? "", ISSUER);
      expect(location.origin + location.pathname).toBe(OTHER_CLIENT.callback);
      expect(location.searchParams.get("error")).toBe("invalid_scope");
    }
    const registration = await issuer.fetch("/api/auth/oauth2/register", {
      method: "POST",
      headers: { origin: ISSUER, "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "CLI",
        token_endpoint_auth_method: "none",
        grant_types: ["urn:ietf:params:oauth:grant-type:device_code"],
        scope: "wallets:read wallets:write",
      }),
    });
    const { client_id } = await registration.json<{ client_id: string }>();
    const device = await issuer.fetch("/api/auth/device/code", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id, scope: "wallets:write", resource: RESOURCE }),
    });
    expect(device.status).toBe(400);
    await expect(device.json()).resolves.toMatchObject({ error: "invalid_scope" });

    expect(decodeJwt(await issueToken(issuer, cookie)).scope).toBe(ALL_SCOPES);
    const reader = await issueToken(issuer, cookie, "passkeys:read wallets:read", OTHER_CLIENT);
    expect(decodeJwt(reader).scope).toBe("passkeys:read wallets:read");
  },
);

function api(issuer: Issuer, token: string, method: string, path: string, body?: unknown) {
  return issuer.fetch(`/api/account${path}`, {
    method,
    headers: {
      origin: ACCOUNTS,
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface PasskeyList {
  passkeys: Array<{ id: string; walletCapable: boolean }>;
  attachable: boolean;
}

it("refuses a passkey created on the issuer origin", async () => {
  const issuer = await createIssuer();
  const { cookie } = await googleAccount(issuer);
  const token = await issueToken(issuer, cookie);
  const started = await api(issuer, token, "POST", "/passkeys/options", { name: "Laptop" });
  const { options, state } = await started.json<{
    options: { challenge: string; rp: { id: string }; user: { id: string } };
    state: string;
  }>();

  const attached = await api(issuer, token, "POST", "/passkeys", {
    name: "Laptop",
    response: createAuthenticator(ISSUER).register(options),
    state,
  });

  expect(attached.status).toBe(400);
  await expect((await api(issuer, token, "GET", "/passkeys")).json()).resolves.toMatchObject({
    passkeys: [],
  });
});

it(
  "attaches a passkey created on the Accounts origin, turns on its wallet, and removes it",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const { cookie } = await googleAccount(issuer);
    const token = await issueToken(issuer, cookie);
    const authenticator = createAuthenticator(ACCOUNTS);
    const list = async () => (await api(issuer, token, "GET", "/passkeys")).json<PasskeyList>();
    await expect(list()).resolves.toEqual({ passkeys: [], attachable: true });

    const started = await api(issuer, token, "POST", "/passkeys/options", { name: "Laptop" });
    expect(started.status).toBe(200);
    const { options, state } = await started.json<{
      options: { challenge: string; rp: { id: string }; user: { id: string } };
      state: string;
    }>();
    expect(options.rp.id).toBe("auth.example.com");
    expect(options.user.id).toBe("qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo");
    const response = authenticator.register(options);
    const attached = await api(issuer, token, "POST", "/passkeys", {
      name: "Laptop",
      response,
      state,
    });
    expect(attached.status).toBe(201);
    const { passkeys } = await list();
    expect(passkeys).toEqual([
      {
        id: expect.any(String),
        name: "Laptop",
        backedUp: false,
        createdAt: expect.any(String),
        role: "attached",
        walletCapable: false,
        removable: true,
      },
    ]);
    const passkeyId = passkeys[0]?.id ?? "";

    const capability = await api(issuer, token, "POST", `/passkeys/${passkeyId}/wallet/options`);
    expect(capability.status).toBe(200);
    const proof = await capability.json<{
      request_id: string;
      options: { challenge: string; rpId: string };
      signing_message: string;
      wallet_profile: string;
      account_index: number;
    }>();
    expect(proof).toMatchObject({ wallet_profile: "evm", account_index: 0 });
    const wallet = await signPrfWallet(new Uint8Array(32).fill(9), "evm", 0, proof.signing_message);
    const enabled = await api(issuer, token, "POST", `/passkeys/${passkeyId}/wallet`, {
      request_id: proof.request_id,
      response: authenticator.assert(proof.options),
      address: wallet.address,
      signature: wallet.signature,
    });
    expect(enabled.status).toBe(204);
    expect((await list()).passkeys).toEqual([expect.objectContaining({ walletCapable: true })]);

    expect((await api(issuer, token, "DELETE", `/passkeys/${passkeyId}`)).status).toBe(204);
    await expect(list()).resolves.toEqual({ passkeys: [], attachable: true });
  },
);

it(
  "refuses to attach or enable a credential after a stale sign-in, as deletion does",
  { timeout: 15_000 },
  async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const issuer = await createIssuer();
    const { cookie } = await googleAccount(issuer);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    const token = await issueToken(issuer, cookie);

    for (const [method, path, body] of [
      ["POST", "/passkeys/options", { name: "Laptop" }],
      ["POST", "/passkeys", { name: "Laptop", response: {}, state: "state" }],
      ["POST", "/passkeys/passkey-1/wallet/options", undefined],
      ["POST", "/wallets", { message: "message", signature: "signature" }],
    ] as const) {
      const refused = await api(issuer, token, method, path, body);
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toContain("insufficient_user_authentication");
    }
    expect((await api(issuer, token, "GET", "/passkeys")).status).toBe(200);
    expect((await api(issuer, token, "POST", "/wallets/nonce")).status).toBe(200);
  },
);

async function siwxMessage(issuer: Issuer, token: string, seed: number, profile: "evm" | "solana") {
  const nonce = await api(issuer, token, "POST", "/wallets/nonce");
  expect(nonce.status).toBe(200);
  const root = () => new Uint8Array(32).fill(seed);
  const { address } = await signPrfWallet(root(), profile, 0, "address");
  const message = [
    `app.auth.example.com wants you to sign in with your ${profile === "evm" ? "Ethereum" : "Solana"} account:`,
    address,
    "",
    "Attach to Triad.",
    "",
    "URI: https://app.auth.example.com",
    "Version: 1",
    `Chain ID: ${profile === "evm" ? "1" : "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"}`,
    `Nonce: ${(await nonce.json<{ nonce: string }>()).nonce}`,
    `Issued At: ${new Date().toISOString()}`,
  ].join("\n");
  const { signature } = await signPrfWallet(root(), profile, 0, message);

  return { address, message, signature };
}

interface WalletList {
  wallets: Array<{ id: string; address: string }>;
  attachable: boolean;
  shared: Array<{ app: string; name: string; address: string | null }>;
}

it(
  "attaches wallets signed for the Accounts host, picks one for an app, and removes it",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const { accountSub, cookie } = await googleAccount(issuer);
    const token = await issueToken(issuer, cookie);
    const list = async () => (await api(issuer, token, "GET", "/wallets")).json<WalletList>();
    const now = new Date();
    await issuer.database
      .insert(oauthClient)
      .values({ id: "wallet-app", clientId: "wallet-app", redirectUris: "[]", name: "Wallet App" });
    await issuer.database.insert(oauthConsent).values({
      id: "wallet-consent",
      clientId: "wallet-app",
      userId: accountSub,
      scopes: JSON.stringify(["openid", "wallet"]),
      createdAt: now,
      updatedAt: now,
    });

    const evm = await siwxMessage(issuer, token, 5, "evm");
    expect((await api(issuer, token, "POST", "/wallets", evm)).status).toBe(201);
    const solana = await siwxMessage(issuer, token, 6, "solana");
    expect((await api(issuer, token, "POST", "/wallets", solana)).status).toBe(201);
    const listed = await list();
    expect(listed).toEqual({
      wallets: [
        {
          id: expect.any(String),
          address: evm.address.toLowerCase(),
          family: "evm",
          removable: true,
        },
        { id: expect.any(String), address: solana.address, family: "sol", removable: true },
      ],
      attachable: true,
      shared: [{ app: "wallet-app", name: "Wallet App", address: evm.address.toLowerCase() }],
    });

    const picked = await api(issuer, token, "PUT", "/wallets/shared/wallet-app", {
      address: solana.address,
    });
    expect(picked.status).toBe(204);
    expect((await list()).shared).toEqual([
      { app: "wallet-app", name: "Wallet App", address: solana.address },
    ]);

    expect((await api(issuer, token, "DELETE", `/wallets/${listed.wallets[1]?.id}`)).status).toBe(
      204,
    );
    expect((await list()).wallets).toEqual([
      expect.objectContaining({ address: evm.address.toLowerCase() }),
    ]);
  },
);

it(
  "keeps a wallet Identity Source's own wallet and offers no attachment",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const { address } = await signPrfWallet(new Uint8Array(32).fill(3), "evm", 0, "address");
    const nonce = await issuer.fetch("/api/auth/siwx/nonce", {
      method: "POST",
      headers: { origin: ISSUER, "content-type": "application/json" },
      body: "{}",
    });
    const message = [
      "app.auth.example.com wants you to sign in with your Ethereum account:",
      address,
      "",
      "Sign in to Triad.",
      "",
      "URI: https://app.auth.example.com",
      "Version: 1",
      "Chain ID: 1",
      `Nonce: ${(await nonce.json<{ nonce: string }>()).nonce}`,
      `Issued At: ${new Date().toISOString()}`,
    ].join("\n");
    const { signature } = await signPrfWallet(new Uint8Array(32).fill(3), "evm", 0, message);
    const signedIn = await issuer.fetch("/api/auth/siwx/verify", {
      method: "POST",
      headers: { origin: ISSUER, "content-type": "application/json" },
      body: JSON.stringify({ message, signature }),
    });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    const token = await issueToken(issuer, cookie);

    const { wallets, attachable } = await (
      await api(issuer, token, "GET", "/wallets")
    ).json<WalletList>();
    expect(wallets).toEqual([
      expect.objectContaining({ address: address.toLowerCase(), removable: false }),
    ]);
    expect(attachable).toBe(false);
    await expect((await api(issuer, token, "GET", "/passkeys")).json()).resolves.toEqual({
      passkeys: [],
      attachable: false,
    });
    const removal = await api(issuer, token, "DELETE", `/wallets/${wallets[0]?.id}`);
    expect(removal.status).toBe(400);
  },
);

it(
  "publishes every credential operation in OpenAPI and as an MCP tool with the same checks",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const { cookie } = await googleAccount(issuer);
    const reader = await issueToken(issuer, cookie, "sessions:read");
    const writer = await issueToken(issuer, cookie);

    const document = await (
      await issuer.fetch("/api/account/openapi.json")
    ).json<{
      paths: Record<string, Record<string, { operationId: string; requestBody?: unknown }>>;
    }>();
    expect(Object.keys(document.paths["/api/account/passkeys"] ?? {})).toEqual(["get", "post"]);
    expect(document.paths["/api/account/wallets/shared/{app}"]?.put).toMatchObject({
      operationId: "shareWallet",
      requestBody: { required: true },
    });

    const rpc = (token: string, method: string, params?: unknown) =>
      api(issuer, token, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method, params });
    const { result } = await (
      await rpc(writer, "tools/list")
    ).json<{
      result: { tools: Array<{ name: string }> };
    }>();
    expect(result.tools.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["listPasskeys", "attachPasskey", "attachWallet", "shareWallet"]),
    );
    const listPasskeys = { name: "listPasskeys" };
    expect((await rpc(reader, "tools/call", listPasskeys)).status).toBe(403);
    await expect((await rpc(writer, "tools/call", listPasskeys)).json()).resolves.toMatchObject({
      result: { content: [{ type: "text", text: '{"passkeys":[],"attachable":true}' }] },
    });
    const share = { name: "shareWallet", arguments: { app: "wallet-app", address: "0x1" } };
    expect((await rpc(reader, "tools/call", share)).status).toBe(403);
  },
);
