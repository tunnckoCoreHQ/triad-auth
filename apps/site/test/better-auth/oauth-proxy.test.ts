import { createEmulator, type Emulator } from "emulate";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import { account, session, user } from "../../src/better-auth/drizzle-schema";
import type { TriadEnv } from "../../src/better-auth/env";
import { accountSubject, openProfileEncryptedData } from "../../src/better-auth/identity";
import { createTestDatabase } from "../database";

const NIGHTLY = "https://nightly.triad-auth.wgw.lol";
const PREVIEW = "https://pr-123.nightly.triad-auth.wgw.lol";
const PRODUCTION = "https://triad-auth.wgw.lol";
const PROXY_SECRET = "oauth-proxy-secret-with-enough-entropy-1234567890";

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

async function startGoogle(auth: { handler(request: Request): Promise<Response> }, origin: string) {
  const response = await auth.handler(
    new Request(`${origin}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        provider: "google",
        callbackURL: `https://app.${new URL(origin).host}/`,
      }),
    }),
  );
  const { url } = await response.json<{ url: string }>();

  return { response, authorization: new URL(url) };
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
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);

      return realFetch(new Request(emulated(request.url), request));
    });

    const start = await startGoogle(preview.auth, PREVIEW);
    expect(start.authorization.searchParams.get("redirect_uri")).toBe(
      `${NIGHTLY}/api/auth/callback/google`,
    );
    const provider = new URL(emulated(start.authorization.href));
    await realFetch(provider);
    const approval = await realFetch(new URL("/o/oauth2/v2/auth/callback", provider), {
      method: "POST",
      body: new URLSearchParams({
        ...Object.fromEntries(provider.searchParams),
        email: "ada@example.com",
      }),
      redirect: "manual",
    });
    const nightlyCallback = await nightly.auth.handler(
      new Request(approval.headers.get("location") ?? ""),
    );
    const handoff = new URL(nightlyCallback.headers.get("location") ?? "");
    expect(handoff.origin + handoff.pathname).toBe(
      `${PREVIEW}/api/auth/callback/google/oauth-proxy`,
    );

    const completion = await preview.auth.handler(
      new Request(handoff, { headers: { cookie: cookies(start.response) } }),
    );
    expect(completion.headers.get("location")).toBe(
      "https://app.pr-123.nightly.triad-auth.wgw.lol/",
    );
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

  it("sends nightly and production provider callbacks to their own issuer", async () => {
    const nightly = await createIssuer(NIGHTLY, { OAUTH_PROXY_SECRET: PROXY_SECRET });
    const production = await createIssuer(PRODUCTION);

    const fromNightly = await startGoogle(nightly.auth, NIGHTLY);
    const fromProduction = await startGoogle(production.auth, PRODUCTION);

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
