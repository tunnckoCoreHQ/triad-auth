import { ACCOUNT_SCOPES } from "identity/account-scopes";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { expect, it } from "vitest";

import { handleAccountRequest } from "../../src/account";
import { operations } from "../../src/account/operations";
import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import {
  jwks,
  oauthClient,
  oauthConsent,
  session,
  user,
} from "../../src/better-auth/drizzle-schema";
import type { TriadEnv } from "../../src/better-auth/env";
import { createTestDatabase } from "../database";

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

async function setup() {
  const { database, binding } = await createTestDatabase();
  const env = createEnv({ DB: binding });
  const auth = createTriadAuth(env, createTriadConfiguration(env));
  const url = `${env.AUTH_ORIGIN}/api/account`;
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const now = new Date();
  await database.insert(jwks).values({
    id: "key",
    publicKey: JSON.stringify(await exportJWK(publicKey)),
    privateKey: "",
    createdAt: now,
  });
  const clientId = "https://app.example.org/client.json";
  await database
    .insert(oauthClient)
    .values({ id: "app", clientId, redirectUris: "[]", name: "Accounts" });
  for (const id of ["alice", "bob"]) {
    await database.insert(user).values({
      id,
      provider: "key",
      name: id,
      email: `${id}@example.org`,
      providerSub: id,
    });
    await database.insert(session).values({
      id,
      userId: id,
      token: `${id}-secret`,
      expiresAt: new Date(Date.now() + 60000),
    });
    await database.insert(oauthConsent).values({
      id,
      clientId,
      userId: id,
      scopes: JSON.stringify(ACCOUNT_SCOPES),
      createdAt: now,
      updatedAt: now,
    });
  }
  async function send(
    path: string,
    claims: Record<string, unknown>,
    method = "GET",
    body?: unknown,
  ) {
    const token = await new SignJWT({
      sub: "pairwise",
      account_sub: "alice",
      sid: "alice",
      client_id: clientId,
      iss: `${env.AUTH_ORIGIN}/api/auth`,
      aud: url,
      ...claims,
    })
      .setProtectedHeader({ alg: "ES256", typ: "at+jwt", kid: "key" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .setJti(crypto.randomUUID())
      .sign(privateKey);
    return handleAccountRequest(
      new Request(url + path, {
        method,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
      env,
      auth,
    );
  }
  const anonymous = (path: string, init: RequestInit) =>
    handleAccountRequest(new Request(url + path, init), env, auth);
  return { send, anonymous, clientId, database };
}

it("ends every other session of the account, and only of that account", async () => {
  const { send, database } = await setup();
  const expiresAt = new Date(Date.now() + 60_000);
  await database
    .insert(session)
    .values(
      ["phone", "tablet"].map((id) => ({ id, userId: "alice", token: `${id}-secret`, expiresAt })),
    );

  expect((await send("/sessions", { scope: "sessions:read" }, "DELETE")).status).toBe(403);
  expect((await send("/sessions", { scope: "sessions:revoke" }, "DELETE")).status).toBe(204);
  const left = await database.select({ id: session.id }).from(session).orderBy(session.id);
  expect(left).toEqual([{ id: "alice" }, { id: "bob" }]);
});

it("checks audience, scope, session ownership and revocation", async () => {
  const { send, database } = await setup();
  const scope = "sessions:read";
  expect((await send("/sessions", { scope, aud: "other" })).status).toBe(401);
  expect((await send("/sessions", { scope: "apps:read" })).status).toBe(403);
  const response = await send("/sessions", { scope });
  expect(await response.json()).toEqual({
    sessions: [
      {
        id: "alice",
        current: true,
        device: null,
        createdAt: expect.any(String),
        expiresAt: expect.any(String),
      },
    ],
  });
  for (const id of ["bob", "alice"]) {
    expect((await send(`/sessions/${id}`, { scope: "sessions:revoke" }, "DELETE")).status).toBe(
      204,
    );
  }
  expect(await database.select({ id: session.id }).from(session)).toEqual([{ id: "bob" }]);
  expect((await send("/sessions", { scope })).status).toBe(401);
});

it("revokes only the caller's consent, including for device tokens without sid", async () => {
  const { send, database, clientId } = await setup();
  const claims = { scope: "apps:read", sid: undefined };
  expect(await (await send("/apps", claims)).json()).toEqual({
    apps: [
      {
        id: clientId,
        name: "Accounts",
        pairwiseSub: expect.stringMatching(/^pws_[0-9a-f]{64}$/),
        scopes: ACCOUNT_SCOPES,
        approvedAt: expect.any(String),
      },
    ],
  });
  expect(
    (await send(`/apps/${encodeURIComponent(clientId)}`, { scope: "apps:revoke" }, "DELETE"))
      .status,
  ).toBe(204);
  expect((await send("/apps", claims)).status).toBe(401);
  expect(await database.select({ id: oauthConsent.id }).from(oauthConsent)).toEqual([
    { id: "bob" },
  ]);
});

it("requires fresh grant authentication even for newly minted tokens", async () => {
  const { send, database } = await setup();
  const now = Math.floor(Date.now() / 1000);
  const scope = "account:delete";
  for (const time of [undefined, now - 301, now + 60]) {
    expect((await send("", { scope, triad_auth_time: time }, "DELETE")).status).toBe(401);
  }
  expect((await send("", { scope, triad_auth_time: now }, "DELETE")).status).toBe(204);
  expect(await database.select({ id: user.id }).from(user)).toEqual([{ id: "bob" }]);
});

it("publishes Better Auth and account operations and keeps account tokens off the MCP server", async () => {
  const { send, anonymous } = await setup();
  const response = await anonymous("/openapi.json", {});
  const document = await response.json<{
    openapi: string;
    paths: Record<string, unknown>;
  }>();
  expect(document.paths["/api/auth/get-session"]).toBeDefined();
  for (const op of operations) {
    expect(document.paths[`/api/account${op.path}`]).toMatchObject({
      [op.method.toLowerCase()]: { operationId: op.name, security: [{ accountOAuth: [op.scope] }] },
    });
  }
  expect(document.openapi).toBe("3.1.1");
  expect(document.paths["/api/account/sessions"]).toMatchObject({
    get: {
      responses: {
        200: {
          content: {
            "application/json": {
              schema: {
                properties: {
                  sessions: {
                    items: {
                      properties: {
                        device: { type: ["string", "null"] },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  const mcpMetadata =
    'resource_metadata="https://auth.example.com/.well-known/oauth-protected-resource/api/account/mcp"';
  const anonymousMcp = await anonymous("/mcp", { method: "POST", body: "{}" });
  expect(anonymousMcp.status).toBe(401);
  expect(anonymousMcp.headers.get("www-authenticate")).toContain(mcpMetadata);
  const accountToken = await send("/mcp", { scope: "sessions:read" }, "POST", {});
  expect(accountToken.status).toBe(401);
  expect(accountToken.headers.get("www-authenticate")).toContain(mcpMetadata);
});
