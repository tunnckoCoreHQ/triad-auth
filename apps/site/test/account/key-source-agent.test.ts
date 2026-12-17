import { base64urlnopad } from "@scure/base";
import {
  keyDocumentBytes,
  keyDocumentDigest,
  publicKeySchema,
} from "@tunnckocore/better-auth-key-source";
import { expect, it, onTestFinished, vi } from "vitest";

import { handleAccountRequest } from "../../src/account";
import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import type { TriadEnv } from "../../src/better-auth/env";
import { createTestDatabase } from "../database";

const ORIGIN = "https://auth.example.com";
const CALLBACK = "https://agent.example.com/callback";
const CLIENT_ID = "key-agent";
const ACCOUNT = `${ORIGIN}/api/account`;
const ALL_SCOPES = "sessions:read sessions:revoke apps:read apps:revoke account:delete";

async function createIssuer() {
  const { binding } = await createTestDatabase();
  const env = {
    ASSETS: {} as Fetcher,
    DB: binding,
    AUTH_ORIGIN: ORIGIN,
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
  const auth = createTriadAuth(env, createTriadConfiguration(env));
  const { adapter } = await auth.$context;
  await adapter.create({
    model: "oauthClient",
    data: {
      clientId: CLIENT_ID,
      name: "Key Agent",
      redirectUris: [CALLBACK],
      scopes: ALL_SCOPES.split(" "),
      tokenEndpointAuthMethod: "none",
      grantTypes: ["authorization_code"],
      responseTypes: ["code"],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });

  const request = (path: string, init?: RequestInit) =>
    auth.handler(new Request(`${ORIGIN}/api/auth${path}`, init));
  const post = (path: string, body: unknown, cookie = "") =>
    request(path, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  return { env, auth, request, post };
}

type Issuer = Awaited<ReturnType<typeof createIssuer>>;

async function generateKey() {
  const keys = await crypto.subtle.generateKey("ML-DSA-65", true, ["sign", "verify"]);
  if (!("privateKey" in keys)) {
    throw new Error("Expected an ML-DSA-65 key pair");
  }
  const { kty, alg, ...jwk } = await crypto.subtle.exportKey("jwk", keys.publicKey);

  return {
    publicKey: publicKeySchema.parse({ kty, alg, pub: "pub" in jwk ? jwk.pub : undefined }),
    privateKey: keys.privateKey,
  };
}

async function createAgent(issuer: Issuer) {
  const [{ publicKey, privateKey }, next] = await Promise.all([generateKey(), generateKey()]);
  const sign = async (document: Parameters<typeof keyDocumentBytes>[0]) =>
    base64urlnopad.encode(
      new Uint8Array(await crypto.subtle.sign("ML-DSA-65", privateKey, keyDocumentBytes(document))),
    );
  const event = {
    kind: "inception",
    sequence: 0,
    publicKey,
    nextKeyDigest: await keyDocumentDigest(next.publicKey),
  } as const;
  const accountId = await keyDocumentDigest(event);
  let target: object = { inception: { event, signature: await sign(event) } };

  return async function signIn() {
    const { nonce } = await (await issuer.post("/key-source/nonce", {})).json<{ nonce: string }>();
    const message = {
      kind: "key-sign-in",
      domain: new URL(ORIGIN).host,
      nonce,
      issuedAt: new Date().toISOString(),
    } as const;
    const response = await issuer.post("/key-source/sign-in", {
      ...target,
      message,
      signature: await sign({ ...message, accountId }),
    });
    expect(response.status).toBe(200);
    target = { accountId };

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
  };
}

async function issueToken(issuer: Issuer, cookie: string, scope: string) {
  const verifier = base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64urlnopad.encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const query = new URLSearchParams({
    response_type: "code",
    resource: ACCOUNT,
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK,
    scope,
    state: "state",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  const authorization = await issuer.request(`/oauth2/authorize?${query}`, { headers: { cookie } });
  let callback = new URL(authorization.headers.get("location") ?? "", ORIGIN);
  if (callback.pathname === "/consent") {
    const consent = await issuer.post(
      "/oauth2/consent",
      { accept: true, scope, oauth_query: callback.search.slice(1) },
      cookie,
    );
    callback = new URL((await consent.json<{ url: string }>()).url);
  }
  const exchange = await issuer.request("/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      resource: ACCOUNT,
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      code: callback.searchParams.get("code") ?? "",
      code_verifier: verifier,
    }),
  });
  expect(exchange.status).toBe(200);

  return (await exchange.json<{ access_token: string }>()).access_token;
}

function call(issuer: Issuer, token: string, method: string, path = "", body?: unknown) {
  return handleAccountRequest(
    new Request(ACCOUNT + path, {
      method,
      headers: { authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    issuer.env,
    issuer.auth,
  );
}

it(
  "lets a Key Identity Source agent manage its account with issued tokens",
  { timeout: 20_000 },
  async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const issuer = await createIssuer();
    const signIn = await createAgent(issuer);
    const firstSession = await signIn();
    const token = await issueToken(issuer, firstSession, ALL_SCOPES);

    const sessions = await (
      await call(issuer, token, "GET", "/sessions")
    ).json<{
      sessions: Array<{ id: string; current: boolean }>;
    }>();
    expect(sessions.sessions).toEqual([expect.objectContaining({ current: true })]);
    const tool = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "listApps" } };
    const apps = await (
      await call(issuer, token, "POST", "/mcp", tool)
    ).json<{
      result: { content: Array<{ type: string; text: string }> };
    }>();
    expect(apps.result.content).toEqual([{ type: "text", text: expect.any(String) }]);
    expect(JSON.parse(apps.result.content[0]?.text ?? "")).toEqual({
      apps: [{ id: CLIENT_ID, name: "Key Agent", scopes: ALL_SCOPES.split(" ") }],
    });
    const readOnly = await issueToken(issuer, firstSession, "sessions:read");
    expect((await call(issuer, readOnly, "POST", "/mcp", tool)).status).toBe(403);
    expect((await call(issuer, readOnly, "GET", "/apps")).status).toBe(403);

    vi.setSystemTime(Date.now() + 10 * 60_000);
    const stale = await issueToken(issuer, firstSession, ALL_SCOPES);
    const refused = await call(issuer, stale, "DELETE");
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toContain("insufficient_user_authentication");

    const secondSession = await signIn();
    const fresh = await issueToken(issuer, secondSession, ALL_SCOPES);
    const listed = await (
      await call(issuer, fresh, "GET", "/sessions")
    ).json<{
      sessions: Array<{ id: string; current: boolean }>;
    }>();
    expect(listed.sessions).toHaveLength(2);
    const previous = listed.sessions.find((item) => !item.current);
    expect((await call(issuer, fresh, "DELETE", `/sessions/${previous?.id}`)).status).toBe(204);
    expect((await call(issuer, stale, "GET", "/sessions")).status).toBe(401);
    expect((await call(issuer, fresh, "DELETE")).status).toBe(204);
    expect((await call(issuer, fresh, "GET", "/sessions")).status).toBe(401);
    expect(
      await (await issuer.request("/get-session", { headers: { cookie: secondSession } })).json(),
    ).toBeNull();
  },
);
