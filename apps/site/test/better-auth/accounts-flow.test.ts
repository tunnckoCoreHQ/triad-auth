import { secp256k1 } from "@noble/curves/secp256k1.js";
import { base64urlnopad } from "@scure/base";
import {
  type KeyEvent,
  keyDocumentBytes,
  keyDocumentDigest,
  type PublicKey,
} from "@tunnckocore/better-auth-key-source";
import { decodeJwt } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import type { TriadEnv } from "../../src/better-auth/env";
import { handleWalletBrokerRequest } from "../../src/better-auth/wallet";
import { createWorker } from "../../src/index";
import { createTestDatabase } from "../database";

const ISSUER = "https://auth.example.com";
const ACCOUNTS = "https://app.auth.example.com";
const CLIENT_ID = `${ACCOUNTS}/client.json`;
const CALLBACK = `${ACCOUNTS}/callback`;
const RESOURCE = `${ISSUER}/api/account`;
const SCOPE = "openid sessions:read sessions:revoke apps:read apps:revoke account:delete";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function secp256k1Key() {
  const { secretKey } = secp256k1.keygen();
  const point = secp256k1.getPublicKey(secretKey, false);
  const publicKey: PublicKey = {
    kty: "EC",
    crv: "secp256k1",
    x: base64urlnopad.encode(point.slice(1, 33)),
    y: base64urlnopad.encode(point.slice(33)),
  };
  const sign = (document: Parameters<typeof keyDocumentBytes>[0]) =>
    base64urlnopad.encode(secp256k1.sign(keyDocumentBytes(document), secretKey));

  return { publicKey, sign };
}

// Answers the issuer's only outbound calls: DNS-over-HTTPS and the Accounts metadata document.
function stubNetwork() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === "https://cloudflare-dns.com") {
      const answers = url.searchParams.get("type") === "A" ? [{ type: 1, data: "8.8.8.8" }] : [];

      return Response.json({ Status: 0, Answer: answers });
    }
    if (url.href === CLIENT_ID) {
      return Response.json({
        client_id: CLIENT_ID,
        client_name: "Triad Accounts",
        client_uri: `${ACCOUNTS}/`,
        redirect_uris: [CALLBACK],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: SCOPE,
      });
    }

    throw new Error(`Unexpected request to ${url.href}`);
  });
}

async function createIssuer() {
  stubNetwork();
  const { binding } = await createTestDatabase();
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
    fetchAssets: async () =>
      new Response("<!doctype html>", { headers: { "content-type": "text/html" } }),
  });
  const fetch = (path: string, init?: RequestInit) =>
    worker.fetch(
      new Request(`${ISSUER}${path}`, init) as Parameters<typeof worker.fetch>[0],
      env,
      {} as ExecutionContext,
    );
  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(path, {
      method: "POST",
      headers: {
        origin: ISSUER,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });

  return { fetch, post };
}

type Issuer = Awaited<ReturnType<typeof createIssuer>>;

async function signInWithKey(issuer: Issuer): Promise<string> {
  const current = secp256k1Key();
  const event = {
    kind: "inception",
    sequence: 0,
    publicKey: current.publicKey,
    nextKeyDigest: await keyDocumentDigest(secp256k1Key().publicKey),
  } satisfies Extract<KeyEvent, { kind: "inception" }>;
  const nonce = await issuer.post("/api/auth/key-source/nonce", {});
  const message = {
    kind: "key-sign-in",
    domain: new URL(ISSUER).host,
    nonce: (await nonce.json<{ nonce: string }>()).nonce,
    issuedAt: new Date().toISOString(),
  } as const;
  const response = await issuer.post("/api/auth/key-source/sign-in", {
    inception: { event, signature: current.sign(event) },
    message,
    signature: current.sign({ ...message, accountId: await keyDocumentDigest(event) }),
  });
  expect(response.status).toBe(200);

  return response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ");
}

async function pkce() {
  const verifier = base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));

  return { verifier, challenge: base64urlnopad.encode(new Uint8Array(digest)) };
}

function authorizePath(query: Record<string, string>) {
  return `/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK,
    scope: SCOPE,
    resource: RESOURCE,
    state: "accounts-state",
    ...query,
  })}`;
}

describe("Accounts sign-in through the issuer Worker", () => {
  it(
    "issues scoped account tokens with a verifiable sign-in time to the Accounts CIMD client",
    { timeout: 15_000 },
    async () => {
      const issuer = await createIssuer();
      const signedInAfter = Math.floor(Date.now() / 1000);
      const cookie = await signInWithKey(issuer);
      const { verifier, challenge } = await pkce();

      const authorization = await issuer.fetch(
        authorizePath({ code_challenge: challenge, code_challenge_method: "S256" }),
        { headers: { cookie } },
      );
      expect(authorization.status).toBe(302);
      const consentPage = new URL(authorization.headers.get("location") ?? "");
      expect(consentPage.origin + consentPage.pathname).toBe(`${ACCOUNTS}/consent`);

      const consent = await issuer.post(
        "/api/auth/oauth2/consent",
        { accept: true, scope: SCOPE, oauth_query: consentPage.search.slice(1) },
        cookie,
      );
      expect(consent.status).toBe(200);
      const callback = new URL((await consent.json<{ url: string }>()).url);
      expect(`${callback.origin}${callback.pathname}`).toBe(CALLBACK);
      expect(callback.searchParams.get("state")).toBe("accounts-state");

      const exchange = await issuer.fetch("/api/auth/oauth2/token", {
        method: "POST",
        headers: { origin: ACCOUNTS },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: CLIENT_ID,
          redirect_uri: CALLBACK,
          resource: RESOURCE,
          code: callback.searchParams.get("code") ?? "",
          code_verifier: verifier,
        }),
      });
      expect(exchange.status).toBe(200);
      expect(exchange.headers.get("access-control-allow-origin")).toBe(ACCOUNTS);
      const tokens = await exchange.json<{
        access_token: string;
        id_token: string;
        refresh_token?: string;
      }>();
      expect(tokens.refresh_token).toBeUndefined();
      const claims = decodeJwt(tokens.access_token);
      expect(claims).toMatchObject({ client_id: CLIENT_ID, scope: SCOPE });
      expect(claims.aud).toContain(RESOURCE);
      expect(claims.triad_auth_time).toBe(decodeJwt(tokens.id_token).auth_time);
      expect(claims.triad_auth_time).toBeGreaterThanOrEqual(signedInAfter);
      expect(claims.triad_auth_time).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));

      const bearer = { origin: ACCOUNTS, authorization: `Bearer ${tokens.access_token}` };
      const sessions = await issuer.fetch("/api/account/sessions", { headers: bearer });
      expect(sessions.status).toBe(200);
      expect(sessions.headers.get("access-control-allow-origin")).toBe(ACCOUNTS);
      await expect(sessions.json()).resolves.toMatchObject({
        sessions: [{ id: claims.sid, current: true }],
      });

      const deletion = await issuer.fetch("/api/account", { method: "DELETE", headers: bearer });
      expect(deletion.status).toBe(204);
      const session = await issuer.fetch("/api/auth/get-session", { headers: { cookie } });
      await expect(session.json()).resolves.toBeNull();
    },
  );

  it("sends a holder without a Triad Session to the Accounts sign-in screen", async () => {
    const issuer = await createIssuer();
    const { challenge } = await pkce();

    const authorization = await issuer.fetch(
      authorizePath({ code_challenge: challenge, code_challenge_method: "S256" }),
    );

    expect(authorization.status).toBe(302);
    const signIn = new URL(authorization.headers.get("location") ?? "");
    expect(signIn.origin + signIn.pathname).toBe(`${ACCOUNTS}/sign-in`);
    expect(signIn.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(signIn.searchParams.get("sig")).toEqual(expect.any(String));
  });

  it("refuses any Accounts callback except its own", async () => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);
    const { challenge } = await pkce();

    const authorization = await issuer.fetch(
      authorizePath({
        redirect_uri: `${ACCOUNTS}/elsewhere`,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }),
      { headers: { cookie } },
    );

    const location = new URL(authorization.headers.get("location") ?? "", ISSUER);
    expect(location.origin).toBe(ISSUER);
    expect(location.searchParams.get("error")).toBe("invalid_redirect");
  });

  it.each([
    ["no PKCE challenge", {}],
    ["a plain PKCE challenge", { code_challenge: "x".repeat(43), code_challenge_method: "plain" }],
  ])("returns Accounts an error instead of a code for %s", async (_label, query) => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);

    const authorization = await issuer.fetch(authorizePath(query), { headers: { cookie } });

    const location = new URL(authorization.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe(CALLBACK);
    expect(location.searchParams.get("error")).toBe("invalid_request");
    expect(location.searchParams.has("code")).toBe(false);
  });
});

describe("Accounts screens calling the issuer", () => {
  it("reads the Triad Session from the Accounts origin with credentials", async () => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);

    const session = await issuer.fetch("/api/auth/get-session", {
      headers: { origin: ACCOUNTS, cookie },
    });

    expect(session.status).toBe(200);
    expect(session.headers.get("access-control-allow-origin")).toBe(ACCOUNTS);
    expect(session.headers.get("access-control-allow-credentials")).toBe("true");
    await expect(session.json()).resolves.toMatchObject({ user: { provider: "key" } });
  });

  it.each([
    [ACCOUNTS, 200],
    ["https://app.other.example.com", 403],
  ])("accepts a cookie-bearing action from %s with status %i", async (origin, status) => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);

    const response = await issuer.fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { origin, cookie, "content-type": "application/json" },
      body: "{}",
    });

    expect(response.status).toBe(status);
  });

  it.each([
    [ISSUER, "forbidden"],
    [ACCOUNTS, "invalid_request"],
  ])("checks the wallet broker origin %s first", async (origin, error) => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);

    const response = await issuer.fetch("/api/wallet/inspect", {
      method: "POST",
      headers: { origin, cookie, "content-type": "application/json" },
      body: "{}",
    });

    await expect(response.json()).resolves.toMatchObject({ error });
  });
});

describe("device authorization through the issuer Worker", () => {
  const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
  const DEVICE_SCOPE = "openid sessions:read";

  async function registerCli(issuer: Issuer): Promise<string> {
    const registration = await issuer.post("/api/auth/oauth2/register", {
      client_name: "Triad CLI",
      token_endpoint_auth_method: "none",
      grant_types: [DEVICE_GRANT],
      scope: DEVICE_SCOPE,
    });
    expect(registration.status).toBe(201);

    return (await registration.json<{ client_id: string }>()).client_id;
  }

  it(
    "returns scoped account tokens after the holder approves the code",
    { timeout: 15_000 },
    async () => {
      const issuer = await createIssuer();
      const clientId = await registerCli(issuer);
      const request = await issuer.fetch(
        "/api/auth/device/code",
        form({ client_id: clientId, scope: DEVICE_SCOPE, resource: RESOURCE }),
      );
      expect(request.status).toBe(200);
      const { device_code, user_code, verification_uri } = await request.json<{
        device_code: string;
        user_code: string;
        verification_uri: string;
      }>();
      expect(verification_uri).toBe(`${ACCOUNTS}/device`);
      const redeem = () =>
        issuer.fetch(
          "/api/auth/oauth2/token",
          form({ grant_type: DEVICE_GRANT, device_code, client_id: clientId }),
        );
      await expect((await redeem()).json()).resolves.toMatchObject({
        error: "authorization_pending",
      });

      const cookie = await signInWithKey(issuer);
      const approval = await issuer.fetch(
        `/api/auth/oauth2/authorize?${new URLSearchParams({ user_code })}`,
        { headers: { cookie } },
      );
      expect(approval.status).toBe(302);
      const consentPage = new URL(approval.headers.get("location") ?? "");
      expect(consentPage.origin + consentPage.pathname).toBe(`${ACCOUNTS}/consent`);
      const consent = await issuer.post(
        "/api/auth/oauth2/consent",
        { accept: true, oauth_query: consentPage.search.slice(1) },
        cookie,
      );
      expect(consent.status).toBe(200);
      const completion = new URL((await consent.json<{ url: string }>()).url);
      expect(completion.origin + completion.pathname).toBe(`${ACCOUNTS}/device`);
      expect(completion.searchParams.get("status")).toBe("approved");

      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 6_000);
      const exchange = await redeem();
      expect(exchange.status).toBe(200);
      const { access_token } = await exchange.json<{ access_token: string }>();
      const claims = decodeJwt(access_token);
      expect(claims).toMatchObject({ client_id: clientId, scope: DEVICE_SCOPE });
      expect(claims.aud).toContain(RESOURCE);
      expect(claims.triad_auth_time).toEqual(expect.any(Number));
      const sessions = await issuer.fetch("/api/account/sessions", {
        headers: { authorization: `Bearer ${access_token}` },
      });
      expect(sessions.status).toBe(200);
      const apps = await issuer.fetch("/api/account/apps", {
        headers: { authorization: `Bearer ${access_token}` },
      });
      expect(apps.status).toBe(403);
    },
  );

  it("refuses the retired session client", async () => {
    const issuer = await createIssuer();

    const response = await issuer.fetch(
      "/api/auth/device/code",
      form({ client_id: "triad-auth", scope: "openid" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_client" });
  });

  it.each([
    ["GET", "/api/auth/device?user_code=ABCD2345"],
    ["POST", "/api/auth/device/approve"],
    ["POST", "/api/auth/device/deny"],
    ["POST", "/api/auth/device/token"],
    ["GET", "/api/auth/device/disclosure?user_code=ABCD2345"],
  ])("removes the first-party device route %s %s", async (method, path) => {
    const issuer = await createIssuer();
    const cookie = await signInWithKey(issuer);

    const response = await issuer.fetch(path, {
      method,
      headers: { origin: ISSUER, cookie, "content-type": "application/json" },
      ...(method === "POST" ? { body: JSON.stringify({ userCode: "ABCD2345" }) } : {}),
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type") ?? "").not.toMatch(/html/);
  });
});

const form = (body: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(body),
});

describe("unknown issuer routes", () => {
  it.each(["/api", "/api/unknown", "/api/account/unknown", "/api/auth/unknown"])(
    "answers %s with an error instead of the site",
    async (path) => {
      const issuer = await createIssuer();

      const response = await issuer.fetch(path);

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type") ?? "").not.toMatch(/html/);
    },
  );
});
