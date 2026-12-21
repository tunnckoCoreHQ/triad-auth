import {
  Client,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { base64urlnopad } from "@scure/base";
import {
  type KeyEvent,
  keyDocumentBytes,
  keyDocumentDigest,
  type PublicKey,
} from "@tunnckocore/better-auth-key-source";
import { createLocalJWKSet, decodeJwt, jwtVerify } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { signPrfWallet } from "wallets/signatures";
import { z } from "zod";

import { operations } from "../../src/account/operations";
import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import type { TriadEnv } from "../../src/better-auth/env";
import { handleWalletBrokerRequest } from "../../src/better-auth/wallet";
import { createWorker } from "../../src/index";
import { createTestDatabase } from "../database";
import { googleAccount } from "./google-account";

const ISSUER = "https://auth.example.com";
const MCP = `${ISSUER}/api/account/mcp`;
const MCP_METADATA = `${ISSUER}/.well-known/oauth-protected-resource/api/account/mcp`;
const TOOLS = "https://tools.example.net";
const TOOLS_MCP = `${TOOLS}/mcp`;
const TOOLS_METADATA = `${TOOLS}/.well-known/oauth-protected-resource/mcp`;
// Protected resource metadata that other MCP servers publish, by its URL.
const RESOURCE_METADATA: Record<string, object> = {
  [TOOLS_METADATA]: {
    resource: TOOLS_MCP,
    authorization_servers: [`${ISSUER}/api/auth`],
    scopes_supported: ["openid"],
    resource_name: "Tools",
  },
  "https://elsewhere.example.net/.well-known/oauth-protected-resource/mcp": {
    resource: "https://elsewhere.example.net/mcp",
    authorization_servers: ["https://as.example.net"],
  },
  "https://scoped.example.net/.well-known/oauth-protected-resource/mcp": {
    resource: "https://scoped.example.net/mcp",
    authorization_servers: [`${ISSUER}/api/auth`],
    scopes_supported: ["tools:read"],
  },
};
const AGENT = "https://agent.example.org/client.json";
const CALLBACK = "https://agent.example.org/callback";
const READ_SCOPES = "sessions:read apps:read passkeys:read wallets:read";
const AGENT_SCOPES = [
  "sessions:read",
  "sessions:revoke",
  "apps:read",
  "apps:revoke",
  "account:delete",
  "passkeys:read",
  "passkeys:write",
  "wallets:read",
  "wallets:write",
].join(" ");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Answers the issuer's only outbound calls: DNS-over-HTTPS, the agent's metadata document and
// the protected resource metadata of other MCP servers.
function stubNetwork() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === "https://cloudflare-dns.com") {
      const answers = url.searchParams.get("type") === "A" ? [{ type: 1, data: "8.8.8.8" }] : [];

      return Response.json({ Status: 0, Answer: answers });
    }
    if (url.href === AGENT) {
      return Response.json({
        client_id: AGENT,
        client_name: "Agent",
        client_uri: "https://agent.example.org/",
        redirect_uris: [CALLBACK],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: AGENT_SCOPES,
      });
    }
    const metadata = RESOURCE_METADATA[url.href];
    if (metadata) {
      return Response.json(metadata);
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
    // Production assets answer unknown paths with the 404 page.
    fetchAssets: async () => new Response("<!doctype html>", { status: 404 }),
  });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    worker.fetch(
      new Request(
        new URL(input instanceof Request ? input.url : input, ISSUER),
        init,
      ) as Parameters<typeof worker.fetch>[0],
      env,
      {} as ExecutionContext,
    );
  const post = (path: string, body: unknown, cookie = "") =>
    fetch(path, {
      method: "POST",
      headers: { origin: ISSUER, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  return { env, fetch, post };
}

type Issuer = Awaited<ReturnType<typeof createIssuer>>;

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

// An autonomous agent's Key Identity Source: the first sign-in incepts the account.
async function keyIdentity(issuer: Issuer) {
  const current = secp256k1Key();
  const event = {
    kind: "inception",
    sequence: 0,
    publicKey: current.publicKey,
    nextKeyDigest: await keyDocumentDigest(secp256k1Key().publicKey),
  } satisfies Extract<KeyEvent, { kind: "inception" }>;
  const accountId = await keyDocumentDigest(event);
  let target: object = { inception: { event, signature: current.sign(event) } };

  return async function signIn(): Promise<string> {
    const nonce = await issuer.post("/api/auth/key-source/nonce", {});
    const message = {
      kind: "key-sign-in",
      domain: new URL(ISSUER).host,
      nonce: (await nonce.json<{ nonce: string }>()).nonce,
      issuedAt: new Date().toISOString(),
    } as const;
    const response = await issuer.post("/api/auth/key-source/sign-in", {
      ...target,
      message,
      signature: current.sign({ ...message, accountId }),
    });
    expect(response.status).toBe(200);
    target = { accountId };

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
  };
}

// The agent's OAuth state, kept in memory, with its client identified by a metadata document.
class Agent implements OAuthClientProvider {
  authorizationUrl: URL | undefined;
  readonly clientMetadataUrl = AGENT;
  readonly redirectUrl = CALLBACK;
  readonly clientMetadata: OAuthClientMetadata = {
    client_name: "Agent",
    redirect_uris: [CALLBACK],
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
  private client: StoredOAuthClientInformation | undefined;
  private saved: StoredOAuthTokens | undefined;
  private verifier = "";
  private discovery: OAuthDiscoveryState | undefined;

  clientInformation() {
    return this.client;
  }

  saveClientInformation(client: StoredOAuthClientInformation) {
    this.client = client;
  }

  tokens() {
    return this.saved;
  }

  saveTokens(tokens: StoredOAuthTokens) {
    this.saved = tokens;
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }

  codeVerifier() {
    return this.verifier;
  }

  saveDiscoveryState(state: OAuthDiscoveryState) {
    this.discovery = state;
  }

  discoveryState() {
    return this.discovery;
  }
}

// The person's browser: follows the authorization request, consents, and lands on the callback.
async function approve(issuer: Issuer, cookie: string, agent: Agent): Promise<URLSearchParams> {
  const request = agent.authorizationUrl;
  if (!request) {
    throw new Error("The agent has not asked for authorization");
  }
  agent.authorizationUrl = undefined;
  const authorization = await issuer.fetch(request.pathname + request.search, {
    headers: { cookie },
  });
  let destination = new URL(authorization.headers.get("location") ?? "", ISSUER);
  if (destination.pathname === "/consent") {
    const consent = await issuer.post(
      "/api/auth/oauth2/consent",
      { accept: true, oauth_query: destination.search.slice(1) },
      cookie,
    );
    destination = new URL((await consent.json<{ url: string }>()).url);
  }
  expect(destination.origin + destination.pathname).toBe(CALLBACK);

  return destination.searchParams;
}

function connect(issuer: Issuer, agent: Agent, server = MCP, fetch = issuer.fetch) {
  const transport = new StreamableHTTPClientTransport(new URL(server), {
    authProvider: agent,
    fetch,
  });
  const client = new Client(
    { name: "agent", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );

  return { transport, client, ready: client.connect(transport) };
}

async function authorizedAgent(issuer: Issuer, cookie: string) {
  const agent = new Agent();
  const first = connect(issuer, agent);
  await expect(first.ready).rejects.toBeInstanceOf(UnauthorizedError);
  const request = agent.authorizationUrl;
  await first.transport.finishAuth(await approve(issuer, cookie, agent));
  const second = connect(issuer, agent);
  await second.ready;

  return { agent, request, client: second.client };
}

// Another app's MCP server: it accepts only Triad tokens issued for its own URL.
function toolsServer(issuer: Issuer) {
  return async (request: Request): Promise<Response> => {
    if (request.url === TOOLS_METADATA) {
      return Response.json(RESOURCE_METADATA[TOOLS_METADATA]);
    }

    const keys = createLocalJWKSet(await (await issuer.fetch("/api/auth/jwks")).json());
    const token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const verified = await jwtVerify(token, keys, {
      issuer: `${ISSUER}/api/auth`,
      audience: TOOLS_MCP,
      typ: "at+jwt",
    }).catch(() => undefined);
    if (!verified) {
      return new Response(null, {
        status: 401,
        headers: { "www-authenticate": `Bearer resource_metadata="${TOOLS_METADATA}"` },
      });
    }

    const server = new McpServer({ name: "tools", version: "1.0.0" });
    server.registerTool("whoami", { description: "Return the Triad account" }, () => ({
      content: [{ type: "text", text: String(verified.payload.account_sub) }],
    }));

    return createMcpHandler(() => server, { responseMode: "json" }).fetch(request);
  };
}

function registerResource(issuer: Issuer, resource: string) {
  return issuer.fetch("/api/auth/oauth2/resources", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ resource }),
  });
}

it(
  "takes an agent through discovery, sign-in, consent, tools and step-up with the official client",
  { timeout: 30_000 },
  async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const issuer = await createIssuer();
    const signIn = await keyIdentity(issuer);
    const staleSession = await signIn();
    vi.setSystemTime(Date.now() + 6 * 60_000);

    const { agent, request, client } = await authorizedAgent(issuer, staleSession);
    expect(Object.fromEntries(request?.searchParams ?? [])).toMatchObject({
      client_id: AGENT,
      resource: MCP,
      scope: READ_SCOPES,
      code_challenge_method: "S256",
    });
    expect(decodeJwt((await agent.tokens())?.access_token ?? "")).toMatchObject({
      aud: MCP,
      scope: READ_SCOPES,
    });

    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(operations.map(({ name }) => name));
    expect(tools.find(({ name }) => name === "deleteAccount")).toMatchObject({
      annotations: { readOnlyHint: false, destructiveHint: true },
    });
    expect(tools.find(({ name }) => name === "listSessions")?.outputSchema).toBeDefined();

    const sessions = await client.callTool({ name: "listSessions", arguments: {} });
    expect(sessions.structuredContent).toEqual({
      sessions: [expect.objectContaining({ current: true })],
    });

    const destructive = connect(issuer, agent);
    await destructive.ready;
    const deletion = () => destructive.client.callTool({ name: "deleteAccount", arguments: {} });
    await expect(deletion()).rejects.toBeInstanceOf(UnauthorizedError);
    expect(agent.authorizationUrl?.searchParams.get("scope")).toBe(`${READ_SCOPES} account:delete`);
    await destructive.transport.finishAuth(await approve(issuer, staleSession, agent));
    await expect(deletion()).rejects.toBeInstanceOf(UnauthorizedError);
    const freshSession = await signIn();
    await destructive.transport.finishAuth(await approve(issuer, freshSession, agent));
    await expect(deletion()).resolves.toMatchObject({ content: [{ type: "text", text: "Done" }] });

    const session = await issuer.fetch("/api/auth/get-session", {
      headers: { cookie: freshSession },
    });
    await expect(session.json()).resolves.toBeNull();
  },
);

it(
  "lets an agent attach and remove a wallet after the Account Holder approves the scope",
  { timeout: 30_000 },
  async () => {
    const issuer = await createIssuer();
    const { cookie } = await googleAccount(issuer.env);
    const { agent, client } = await authorizedAgent(issuer, cookie);
    expect(client.getInstructions()).toContain("https://app.auth.example.com");
    const { client: writer, ready, transport } = connect(issuer, agent);
    await ready;
    const call = async (name: string, input = {}) => {
      const result = await writer.callTool({ name, arguments: input });
      expect(result.isError, JSON.stringify(result.content)).toBeFalsy();

      return result.structuredContent;
    };

    await expect(call("createWalletNonce")).rejects.toBeInstanceOf(UnauthorizedError);
    await transport.finishAuth(await approve(issuer, cookie, agent));
    const nonce = z.object({ nonce: z.string() }).parse(await call("createWalletNonce")).nonce;
    const { address } = await signPrfWallet(new Uint8Array(32).fill(5), "evm", 0, "address");
    const message = [
      "app.auth.example.com wants you to sign in with your Ethereum account:",
      address,
      "",
      "",
      "URI: https://app.auth.example.com",
      "Version: 1",
      "Chain ID: 1",
      `Nonce: ${nonce}`,
      `Issued At: ${new Date().toISOString()}`,
    ].join("\n");
    const { signature } = await signPrfWallet(new Uint8Array(32).fill(5), "evm", 0, message);
    await call("attachWallet", { message, signature });

    const listed = z
      .object({ wallets: z.array(z.object({ id: z.string(), address: z.string() })) })
      .parse(await call("listWallets"));
    expect(listed.wallets).toEqual([{ id: expect.any(String), address: address.toLowerCase() }]);
    await call("removeWallet", { id: listed.wallets[0]?.id });
    expect(await call("listWallets")).toMatchObject({ wallets: [] });
  },
);

it(
  "answers stateless 2026-07-28 requests and accepts only tokens issued for the MCP URL",
  { timeout: 15_000 },
  async () => {
    const issuer = await createIssuer();
    const signIn = await keyIdentity(issuer);
    const { agent } = await authorizedAgent(issuer, await signIn());
    const token = (await agent.tokens())?.access_token ?? "";
    const rpc = (
      method: string,
      { headers = {}, params = {}, version = "2026-07-28", bearer = token } = {},
    ) =>
      issuer.fetch("/api/account/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearer}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-protocol-version": version,
          "mcp-method": method,
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": version,
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        }),
      });

    const anonymous = await rpc("server/discover", { bearer: "" });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toContain(
      `resource_metadata="${MCP_METADATA}"`,
    );
    await expect((await issuer.fetch(MCP_METADATA)).json()).resolves.toMatchObject({
      resource: MCP,
      authorization_servers: [`${ISSUER}/api/auth`],
      scopes_supported: READ_SCOPES.split(" "),
    });

    const discovery = await rpc("server/discover");
    expect(discovery.status).toBe(200);
    await expect(discovery.json()).resolves.toMatchObject({
      result: {
        resultType: "complete",
        supportedVersions: expect.arrayContaining(["2026-07-28"]),
        capabilities: { tools: {} },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "triad-account" } },
        ttlMs: 3_600_000,
        cacheScope: "public",
      },
    });
    await expect((await rpc("tools/list")).json()).resolves.toMatchObject({
      result: { resultType: "complete", ttlMs: 3_600_000, cacheScope: "public" },
    });

    const mismatch = await rpc("tools/list", { headers: { "mcp-method": "server/discover" } });
    expect(mismatch.status).toBe(400);
    await expect(mismatch.json()).resolves.toMatchObject({ error: { code: -32_020 } });
    const unsupported = await rpc("tools/list", { version: "1900-01-01" });
    expect(unsupported.status).toBe(400);
    await expect(unsupported.json()).resolves.toMatchObject({
      error: { code: -32_022, data: { supported: expect.arrayContaining(["2026-07-28"]) } },
    });
    const unknown = await rpc("unknown/method");
    expect(unknown.status).toBe(404);
    await expect(unknown.json()).resolves.toMatchObject({ error: { code: -32_601 } });

    const refused = await rpc("tools/call", {
      headers: { "mcp-name": "revokeApp" },
      params: { name: "revokeApp", arguments: { id: "app" } },
    });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("www-authenticate")).toBe(
      `Bearer error="insufficient_scope", scope="apps:revoke", resource_metadata="${MCP_METADATA}"`,
    );

    expect((await issuer.fetch("/api/account/mcp")).status).toBe(405);
    const foreign = await issuer.fetch("/api/account/mcp", {
      method: "POST",
      headers: { origin: "https://evil.example", authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(foreign.status).toBe(403);
    const rest = await issuer.fetch("/api/account/sessions", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(rest.status).toBe(401);
    expect(rest.headers.get("www-authenticate")).toContain(
      `resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/api/account"`,
    );
  },
);

it("serves a client of an earlier revision through the SDK's stateless fallback", async () => {
  const issuer = await createIssuer();
  const signIn = await keyIdentity(issuer);
  const { agent } = await authorizedAgent(issuer, await signIn());
  const transport = new StreamableHTTPClientTransport(new URL(MCP), {
    authProvider: agent,
    fetch: issuer.fetch,
  });
  const client = new Client({ name: "earlier-agent", version: "1.0.0" });

  await client.connect(transport);

  const sessions = await client.callTool({ name: "listSessions", arguments: {} });
  expect(sessions.structuredContent).toEqual({
    sessions: [expect.objectContaining({ current: true })],
  });
});

it(
  "signs an agent in to another app's MCP server once that server is registered",
  { timeout: 30_000 },
  async () => {
    const issuer = await createIssuer();
    const signIn = await keyIdentity(issuer);
    const cookie = await signIn();
    const tools = toolsServer(issuer);
    const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(input instanceof Request ? input.url : input, ISSUER).origin === TOOLS
        ? tools(new Request(input, init))
        : issuer.fetch(input, init);
    const agent = new Agent();

    const unregistered = connect(issuer, agent, TOOLS_MCP, fetch);
    await expect(unregistered.ready).rejects.toBeInstanceOf(UnauthorizedError);
    const request = agent.authorizationUrl;
    expect(request?.origin).toBe(ISSUER);
    expect(request?.searchParams.get("resource")).toBe(TOOLS_MCP);
    const refused = await issuer.fetch(`${request?.pathname}${request?.search}`, {
      headers: { cookie },
    });
    expect(new URL(refused.headers.get("location") ?? "").searchParams.get("error")).toBe(
      "invalid_target",
    );

    const registered = await registerResource(issuer, TOOLS_MCP);
    expect(registered.status).toBe(200);
    await expect(registered.json()).resolves.toMatchObject({
      resource: TOOLS_MCP,
      resource_name: "Tools",
      authorization_servers: [`${ISSUER}/api/auth`],
    });

    const first = connect(issuer, agent, TOOLS_MCP, fetch);
    await expect(first.ready).rejects.toBeInstanceOf(UnauthorizedError);
    await first.transport.finishAuth(await approve(issuer, cookie, agent));
    const token = decodeJwt((await agent.tokens())?.access_token ?? "");
    expect(token).toMatchObject({ aud: expect.arrayContaining([TOOLS_MCP]), scope: "openid" });

    const { client, ready } = connect(issuer, agent, TOOLS_MCP, fetch);
    await ready;
    await expect(client.callTool({ name: "whoami", arguments: {} })).resolves.toMatchObject({
      content: [{ type: "text", text: token.account_sub }],
    });
    const triad = await issuer.fetch("/api/account/sessions", {
      headers: { authorization: `Bearer ${(await agent.tokens())?.access_token}` },
    });
    expect(triad.status).toBe(401);
  },
);

it("registers only a resource whose metadata names Triad and asks for its scopes", async () => {
  const issuer = await createIssuer();
  const refusals = {
    "https://elsewhere.example.net/mcp": "invalid_target",
    "https://scoped.example.net/mcp": "invalid_scope",
    "https://unpublished.example.net/mcp": "invalid_target",
    "http://tools.example.net/mcp": "invalid_target",
    [MCP]: "invalid_target",
  };

  for (const [resource, error] of Object.entries(refusals)) {
    const response = await registerResource(issuer, resource);
    expect(response.status, resource).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error });
  }
});

it("serves the issuer metadata where RFC 8414 clients look first", async () => {
  const issuer = await createIssuer();
  for (const name of ["oauth-authorization-server", "openid-configuration"]) {
    const response = await issuer.fetch(`/.well-known/${name}/api/auth`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      issuer: `${ISSUER}/api/auth`,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  }
});
