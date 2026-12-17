import { describe, expect, it, vi } from "vitest";

import type { TriadEnv } from "../../src/better-auth/env";
import { createWorker } from "../../src/index";

const context = {} as ExecutionContext;

function createEnv(overrides: Partial<TriadEnv> = {}): TriadEnv {
  return {
    ASSETS: {} as Fetcher,
    DB: {} as D1Database,
    AUTH_ORIGIN: "https://auth.example.com",
    BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters",
    IDENTIFIER_SECRET: "identifier-secret-with-enough-entropy-1234567890",
    RATE_LIMIT_SECRET: "rate-limit-secret-with-enough-entropy-1234567890",
    ENCRYPTION_SECRETS:
      '{"active":"v1","secrets":{"v1":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"}}',
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_CLIENT_SECRET: "google-client-secret",
    GITHUB_CLIENT_ID: "github-client-id",
    GITHUB_CLIENT_SECRET: "github-client-secret",
    TWITTER_CLIENT_ID: "twitter-client-id",
    TWITTER_CLIENT_SECRET: "twitter-client-secret",
    AGENTID_CLIENT_ID: "agentid-client-id",
    AGENTID_CLIENT_SECRET: "agentid-client-secret",
    ...overrides,
  };
}

function createServices() {
  const authHandler = vi.fn(() => new Response("auth"));
  const getSession = vi.fn(async () => ({ user: { id: "acc_session" } }));
  const signJWT = vi.fn(async () => ({ token: "signed-receipt" }));
  const createTriadConfiguration = vi.fn(() => ({ application: "triad" }));
  const createTriadAuth = vi.fn(() => ({
    api: { getSession, signJWT },
    handler: authHandler,
    $context: Promise.resolve({
      secret: "",
      authCookies: { sessionToken: { name: "" } },
      createAuthCookie: (name: string) => ({ name }),
    }),
  }));
  const handleWalletBroker = vi.fn(async () => new Response("wallet"));
  const fetchAssets = vi.fn(async () => new Response("assets"));

  return {
    services: {
      createTriadConfiguration,
      createTriadAuth,
      handleWalletBroker,
      fetchAssets,
    },
    spies: {
      authHandler,
      getSession,
      signJWT,
      createTriadConfiguration,
      createTriadAuth,
      handleWalletBroker,
      fetchAssets,
    },
  };
}

describe("Triad protected-resource metadata routing", () => {
  it.each([
    [
      "Accounts",
      createEnv(),
      "https://auth.example.com/.well-known/oauth-protected-resource/api/account",
      "https://auth.example.com/api/account",
      [
        "openid",
        "email",
        "handle",
        "name",
        "avatar",
        "wallet",
        "chains",
        "chain_id",
        "cred",
        "pubkey",
        "cosekey",
        "owner_name",
        "owner_email",
        "sessions:read",
        "sessions:revoke",
        "apps:read",
        "apps:revoke",
        "account:delete",
        "passkeys:read",
        "passkeys:write",
        "wallets:read",
        "wallets:write",
      ],
    ],
  ])(
    "serves the configured HTTPS %s document before application routing",
    async (_name, env, metadataUrl, resource, scopes) => {
      const { services, spies } = createServices();
      const worker = createWorker(services);
      const request = new Request(metadataUrl) as Parameters<typeof worker.fetch>[0];

      const response = await worker.fetch(request, env, context);

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      await expect(response.json()).resolves.toEqual({
        authorization_servers: ["https://auth.example.com/api/auth"],
        bearer_methods_supported: ["header"],
        resource,
        resource_name: "Triad Accounts",
        scopes_supported: scopes,
      });
      expect(spies.createTriadConfiguration).not.toHaveBeenCalled();
      expect(spies.createTriadAuth).not.toHaveBeenCalled();
      expect(spies.authHandler).not.toHaveBeenCalled();
      expect(spies.fetchAssets).not.toHaveBeenCalled();
    },
  );

  it.each([
    "https://other.example.com/.well-known/oauth-protected-resource/api/account/",
    "https://auth.example.com/.well-known/oauth-protected-resource/api/account/?view=full",
    "https://auth.example.com/.well-known/oauth-protected-resource/unknown",
  ])("answers an unconfigured metadata URL %s with an error", async (url) => {
    const { services, spies } = createServices();
    const worker = createWorker(services);
    const request = new Request(url) as Parameters<typeof worker.fetch>[0];

    const response = await worker.fetch(request, createEnv(), context);

    expect(response.status).toBe(404);
    expect(spies.fetchAssets).not.toHaveBeenCalled();
    expect(spies.createTriadConfiguration).not.toHaveBeenCalled();
    expect(spies.createTriadAuth).not.toHaveBeenCalled();
  });

  it("answers metadata for a local HTTP resource with an error", async () => {
    const { services, spies } = createServices();
    const worker = createWorker(services);
    const request = new Request(
      "http://localhost:8787/.well-known/oauth-protected-resource/api/account/",
    ) as Parameters<typeof worker.fetch>[0];

    const response = await worker.fetch(
      request,
      createEnv({ AUTH_ORIGIN: "http://localhost:8787" }),
      context,
    );

    expect(response.status).toBe(404);
    expect(spies.fetchAssets).not.toHaveBeenCalled();
  });

  it("keeps the exact Better Auth route on the auth handler", async () => {
    const { services, spies } = createServices();
    const worker = createWorker(services);
    const request = new Request("https://auth.example.com/api/auth/oauth2/authorize") as Parameters<
      typeof worker.fetch
    >[0];
    const env = createEnv();

    const response = await worker.fetch(request, env, context);

    expect(await response.text()).toBe("auth");
    expect(spies.createTriadConfiguration).toHaveBeenCalledWith(env);
    expect(spies.authHandler).toHaveBeenCalledWith(request);
    expect(spies.fetchAssets).not.toHaveBeenCalled();
  });

  it("does not wait for an auth instance whose request ended before it started", async () => {
    const { services, spies } = createServices();
    spies.createTriadAuth.mockReturnValueOnce({
      ...services.createTriadAuth(),
      $context: new Promise(() => {}),
    });
    spies.createTriadAuth.mockClear();
    const worker = createWorker(services);
    const request = (path: string) =>
      new Request(`https://auth.example.com${path}`) as Parameters<typeof worker.fetch>[0];

    void worker.fetch(request("/api/account/sessions"), createEnv(), context);
    const response = await worker.fetch(request("/api/auth/get-session"), createEnv(), context);

    expect(await response.text()).toBe("auth");
    expect(spies.createTriadAuth).toHaveBeenCalledTimes(2);
  });

  it("builds one auth instance for every request the Worker serves", async () => {
    const { services, spies } = createServices();
    const worker = createWorker(services);
    const env = createEnv();
    const authRequest = () =>
      new Request("https://auth.example.com/api/auth/get-session") as Parameters<
        typeof worker.fetch
      >[0];
    const walletRequest = new Request(
      "https://auth.example.com/api/wallet/authorize",
    ) as Parameters<typeof worker.fetch>[0];

    await worker.fetch(authRequest(), env, context);
    await worker.fetch(authRequest(), env, context);
    await worker.fetch(walletRequest, env, context);

    expect(spies.createTriadConfiguration).toHaveBeenCalledOnce();
    expect(spies.createTriadAuth).toHaveBeenCalledOnce();
    expect(spies.authHandler).toHaveBeenCalledTimes(2);
    expect(spies.handleWalletBroker).toHaveBeenCalledOnce();
  });

  it.each([
    "/api/account/sessions",
    "/api/auth/sign-in/social",
    "/api/auth/oauth2/token",
    "/api/wallet/inspect",
    "/.well-known/oauth-protected-resource/api/account",
  ])("allows credentialed CORS only from the stage's Accounts origin at %s", async (path) => {
    const { services, spies } = createServices();
    const worker = createWorker(services);
    for (const origin of ["https://app.auth.example.com", "https://app.other.example.com"]) {
      const request = new Request(createEnv().AUTH_ORIGIN + path, {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      }) as Parameters<typeof worker.fetch>[0];
      const response = await worker.fetch(request, createEnv(), context);
      const allowed = origin === "https://app.auth.example.com";
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe(allowed ? origin : null);
      expect(response.headers.get("access-control-allow-credentials")).toBe(
        allowed ? "true" : null,
      );
    }
    expect(spies.authHandler).not.toHaveBeenCalled();
    expect(spies.handleWalletBroker).not.toHaveBeenCalled();
    expect(spies.fetchAssets).not.toHaveBeenCalled();
  });
});
