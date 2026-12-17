import { createEmulator, type Emulator } from "emulate";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { accountsOrigin, createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import { account, session, user } from "../../src/better-auth/drizzle-schema";
import type { TriadEnv } from "../../src/better-auth/env";
import { accountSubject, openProfileEncryptedData } from "../../src/better-auth/identity";
import { createTestDatabase } from "../database";

const NIGHTLY = "https://nightly.triad-auth.wgw.lol";
const PREVIEW = "https://pr-123.nightly.triad-auth.wgw.lol";
const PREVIEW_ACCOUNTS = "https://app.pr-123.nightly.triad-auth.wgw.lol";
const PRODUCTION = "https://triad-auth.wgw.lol";
const PROXY_SECRET = "oauth-proxy-secret-with-enough-entropy-1234567890";
// Provider callbacks and the proxy handoff are top-level browser navigations.
const NAVIGATION = { "sec-fetch-mode": "navigate" };

let google: Emulator;

beforeAll(async () => {
  google = await createEmulator({
    service: "google",
    port: 0,
    seed: {
      google: {
        users: [{ email: "ada@example.com", name: "Ada Lovelace" }],
        oauth_clients: [
          {
            client_id: "google-client-id",
            client_secret: "google-client-secret",
            redirect_uris: [`${NIGHTLY}/api/auth/callback/google`],
          },
        ],
      },
    },
  });
});

afterEach(() => {
  google.reset();
  vi.unstubAllGlobals();
});

afterAll(() => google.close());

function emulated(url: string): string {
  const routes: Array<[string, string]> = [
    ["https://accounts.google.com/o/oauth2/v2/auth", `${google.url}/o/oauth2/v2/auth`],
    ["https://oauth2.googleapis.com/token", `${google.url}/oauth2/token`],
  ];
  for (const [real, local] of routes) {
    if (url.startsWith(real)) {
      return local + url.slice(real.length);
    }
  }

  throw new Error(`Unexpected request to ${url}`);
}

async function createIssuer(origin: string, overrides: Partial<TriadEnv> = {}) {
  const { binding, database } = await createTestDatabase();
  const env: TriadEnv = {
    ASSETS: {} as Fetcher,
    DB: binding,
    AUTH_ORIGIN: origin,
    BETTER_AUTH_SECRET: `${origin}-better-auth-secret`,
    IDENTIFIER_SECRET: "identifier-secret-with-enough-entropy-1234567890",
    RATE_LIMIT_SECRET: "rate-limit-secret-with-enough-entropy-1234567890",
    ENCRYPTION_SECRETS:
      '{"active":"v1","secrets":{"v1":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"}}',
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_CLIENT_SECRET: "google-client-secret",
    GITHUB_CLIENT_ID: "",
    GITHUB_CLIENT_SECRET: "",
    TWITTER_CLIENT_ID: "",
    TWITTER_CLIENT_SECRET: "",
    AGENTID_CLIENT_ID: "",
    AGENTID_CLIENT_SECRET: "",
    ...overrides,
  };
  const auth = createTriadAuth(env, createTriadConfiguration(env));

  return { auth, database, env };
}

function cookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

type Issuer = Awaited<ReturnType<typeof createIssuer>>;

// The Accounts screen starts provider sign-in on the issuer from its own origin.
async function startGoogle(issuer: Issuer, body: Record<string, string>) {
  const origin = issuer.env.AUTH_ORIGIN;
  const response = await issuer.auth.handler(
    new Request(`${origin}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: accountsOrigin(origin) },
      body: JSON.stringify({ provider: "google", ...body }),
    }),
  );
  const { url } = await response.json<{ url: string }>();

  return { response, authorization: new URL(url) };
}

// Ada approves at the emulated Google, and nightly receives the provider callback.
async function approveThroughNightly(nightly: Issuer, authorization: URL) {
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    return realFetch(new Request(emulated(request.url), request));
  });
  const provider = new URL(emulated(authorization.href));
  await realFetch(provider);
  const approval = await realFetch(new URL("/o/oauth2/v2/auth/callback", provider), {
    method: "POST",
    body: new URLSearchParams({
      ...Object.fromEntries(provider.searchParams),
      email: "ada@example.com",
    }),
    redirect: "manual",
  });
  const callback = await nightly.auth.handler(
    new Request(approval.headers.get("location") ?? "", { headers: NAVIGATION }),
  );

  return new URL(callback.headers.get("location") ?? "");
}

describe("social callbacks through the nightly OAuth proxy", () => {
  it("creates the preview session only in the preview database", { timeout: 15_000 }, async () => {
    const preview = await createIssuer(PREVIEW, { OAUTH_PROXY_SECRET: PROXY_SECRET });
    const nightly = await createIssuer(NIGHTLY, {
      OAUTH_PROXY_SECRET: PROXY_SECRET,
      IDENTIFIER_SECRET: "nightly-identifier-secret-with-enough-entropy-123",
      ENCRYPTION_SECRETS:
        '{"active":"v1","secrets":{"v1":"ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8"}}',
    });

    const start = await startGoogle(preview, { callbackURL: `${PREVIEW_ACCOUNTS}/` });
    expect(start.authorization.searchParams.get("redirect_uri")).toBe(
      `${NIGHTLY}/api/auth/callback/google`,
    );
    const handoff = await approveThroughNightly(nightly, start.authorization);
    expect(handoff.origin + handoff.pathname).toBe(
      `${PREVIEW}/api/auth/callback/google/oauth-proxy`,
    );

    const completion = await preview.auth.handler(
      new Request(handoff, { headers: { ...NAVIGATION, cookie: cookies(start.response) } }),
    );
    expect(completion.headers.get("location")).toBe(`${PREVIEW_ACCOUNTS}/`);
    const current = await preview.auth.handler(
      new Request(`${PREVIEW}/api/auth/get-session`, { headers: { cookie: cookies(completion) } }),
    );
    await expect(current.json()).resolves.toMatchObject({ user: { provider: "google" } });
    await expect(preview.database.select().from(session)).resolves.toHaveLength(1);
    const [stored] = await preview.database.select().from(account);
    const [created] = await preview.database.select().from(user);
    expect(created?.id).toBe(
      await accountSubject(preview.env.IDENTIFIER_SECRET, "google", stored?.accountId ?? ""),
    );
    await expect(
      openProfileEncryptedData(
        preview.env.ENCRYPTION_SECRETS,
        created?.id ?? "",
        String(created?.encryptedData),
      ),
    ).resolves.toMatchObject({ profileEmail: "ada@example.com" });
    await expect(nightly.database.select().from(user)).resolves.toEqual([]);
    await expect(nightly.database.select().from(session)).resolves.toEqual([]);
  });

  it(
    "continues the authorization at the Accounts consent screen after a proxied sign-in",
    { timeout: 15_000 },
    async () => {
      const preview = await createIssuer(PREVIEW, { OAUTH_PROXY_SECRET: PROXY_SECRET });
      const nightly = await createIssuer(NIGHTLY, { OAUTH_PROXY_SECRET: PROXY_SECRET });
      const { adapter } = await preview.auth.$context;
      await adapter.create({
        model: "oauthClient",
        data: {
          clientId: "preview-tools",
          redirectUris: ["https://tools.example.org/callback"],
          scopes: ["openid"],
          tokenEndpointAuthMethod: "none",
          grantTypes: ["authorization_code"],
          responseTypes: ["code"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
      const authorize = await preview.auth.handler(
        new Request(
          `${PREVIEW}/api/auth/oauth2/authorize?${new URLSearchParams({
            response_type: "code",
            client_id: "preview-tools",
            redirect_uri: "https://tools.example.org/callback",
            scope: "openid",
            resource: `${PREVIEW}/api/account`,
            state: "tools-state",
            code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
            code_challenge_method: "S256",
          })}`,
        ),
      );
      const signInScreen = new URL(authorize.headers.get("location") ?? "");
      expect(signInScreen.origin + signInScreen.pathname).toBe(`${PREVIEW_ACCOUNTS}/sign-in`);

      const start = await startGoogle(preview, { oauth_query: signInScreen.search.slice(1) });
      const handoff = await approveThroughNightly(nightly, start.authorization);
      const completion = await preview.auth.handler(
        new Request(handoff, { headers: { ...NAVIGATION, cookie: cookies(start.response) } }),
      );

      const consentScreen = new URL(completion.headers.get("location") ?? "");
      expect(consentScreen.origin + consentScreen.pathname).toBe(`${PREVIEW_ACCOUNTS}/consent`);
      expect(consentScreen.searchParams.get("client_id")).toBe("preview-tools");
      const consent = await preview.auth.handler(
        new Request(`${PREVIEW}/api/auth/oauth2/consent`, {
          method: "POST",
          headers: {
            origin: PREVIEW_ACCOUNTS,
            "content-type": "application/json",
            cookie: cookies(completion),
          },
          body: JSON.stringify({ accept: true, oauth_query: consentScreen.search.slice(1) }),
        }),
      );
      const callback = new URL((await consent.json<{ url: string }>()).url);
      expect(callback.origin + callback.pathname).toBe("https://tools.example.org/callback");
      expect(callback.searchParams.get("state")).toBe("tools-state");
      expect(callback.searchParams.get("code")).toEqual(expect.any(String));
    },
  );

  it("sends nightly and production provider callbacks to their own issuer", async () => {
    const nightly = await createIssuer(NIGHTLY, { OAUTH_PROXY_SECRET: PROXY_SECRET });
    const production = await createIssuer(PRODUCTION);

    const fromNightly = await startGoogle(nightly, {});
    const fromProduction = await startGoogle(production, {});

    expect(fromNightly.authorization.searchParams.get("redirect_uri")).toBe(
      `${NIGHTLY}/api/auth/callback/google`,
    );
    expect(fromProduction.authorization.searchParams.get("redirect_uri")).toBe(
      `${PRODUCTION}/api/auth/callback/google`,
    );
  });

  it.each([NIGHTLY, PREVIEW])("refuses to start %s without the proxy secret", async (origin) => {
    await expect(createIssuer(origin)).rejects.toThrow("OAUTH_PROXY_SECRET");
  });
});
