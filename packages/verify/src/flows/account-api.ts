import { type Account, apiJson, authorize, deleteAccount, openAccounts } from "../accounts.ts";
import { check, type Flow, registerClient } from "../harness.ts";
import { claims, field, json, pkce, random, send, text } from "../http.ts";
import { keyIdentity } from "./key-source.ts";

const callback = "https://agent.example.org/callback";
const MCP_VERSION = "2026-07-28";

// The account API answers the Accounts app, describes itself in OpenAPI and challenges a call without a
// token. An agent finds the MCP server, registers, gets consent and calls its tools.
export async function accountApiAndMcp(flow: Flow): Promise<void> {
  const { stage, trace } = flow;
  const resource = `${stage.issuer}/api/account`;
  const mcp = `${resource}/mcp`;
  const browser = flow.browser(stage.issuer);
  const key = await keyIdentity(browser);

  const account: Account = await flow.step("a Key Identity Source signs in", async () =>
    flow.keep({ id: await key.signIn(), browser }),
  );
  const names = await flow.step(
    "the account API serves OpenAPI and challenges a call without a token",
    async () => {
      const document = await json(await send(`${resource}/openapi.json`, {}, trace), "OpenAPI");
      const paths = field(document, "paths");
      check(typeof paths === "object" && paths !== null, "OpenAPI has no paths");
      const operations = Object.entries(paths)
        .filter(([path]) => path.startsWith("/api/account"))
        .flatMap(([, methods]: [string, unknown]) =>
          Object.values(typeof methods === "object" && methods !== null ? methods : {}).map(
            (operation) => text(operation, "operationId"),
          ),
        );
      check(operations.length >= 15, `OpenAPI operations: ${operations.join(" ")}`);
      const anonymous = await send(`${resource}/sessions`, {}, trace);
      check(
        anonymous.status === 401 &&
          anonymous.headers
            .get("www-authenticate")
            ?.includes(
              `resource_metadata="${stage.issuer}/.well-known/oauth-protected-resource/api/account"`,
            ),
        `without a token: HTTP ${anonymous.status} ${anonymous.headers.get("www-authenticate")}`,
      );

      return operations;
    },
  );
  await flow.step(
    "the Accounts app reads the Triad Sessions, Connected Apps, Passkeys and wallets",
    async () => {
      await openAccounts(account);
      const [sessions, apps, passkeys, wallets] = await Promise.all(
        ["/sessions", "/apps", "/passkeys", "/wallets"].map((path) =>
          apiJson(account, "GET", path),
        ),
      );
      const listed = field(apps, "apps");
      check(
        Array.isArray(field(sessions, "sessions")) &&
          Array.isArray(listed) &&
          listed.some((app) => field(app, "name") === "Triad Accounts") &&
          Array.isArray(field(passkeys, "passkeys")) &&
          Array.isArray(field(wallets, "wallets")),
        `sessions ${JSON.stringify(sessions)}, apps ${JSON.stringify(apps)}`,
      );
    },
  );

  const rpc = (token: string, method: string, params: Record<string, unknown> = {}) =>
    send(
      mcp,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-protocol-version": MCP_VERSION,
          "mcp-method": method,
          ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": MCP_VERSION,
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        }),
      },
      trace,
    );

  const scopes = await flow.step(
    "an agent finds the MCP server and its authorization server",
    async () => {
      const anonymous = await rpc("", "server/discover");
      const metadataUrl = /resource_metadata="([^"]+)"/.exec(
        anonymous.headers.get("www-authenticate") ?? "",
      )?.[1];
      check(anonymous.status === 401 && metadataUrl, `without a token: HTTP ${anonymous.status}`);
      const metadata = await json(await send(metadataUrl, {}, trace), "resource metadata");
      const servers = field(metadata, "authorization_servers");
      check(
        metadata.resource === mcp &&
          Array.isArray(servers) &&
          servers[0] === `${stage.issuer}/api/auth`,
        `resource metadata ${JSON.stringify(metadata)}`,
      );
      const supported = field(metadata, "scopes_supported");
      check(
        Array.isArray(supported) && supported.length > 0,
        `scopes ${JSON.stringify(supported)}`,
      );

      return supported.map(String).join(" ");
    },
  );
  const token = await flow.step(
    "the agent registers, gets consent and a token for the MCP URL",
    async () => {
      const server = await json(
        await send(`${stage.issuer}/.well-known/oauth-authorization-server/api/auth`, {}, trace),
        "authorization server metadata",
      );
      check(typeof server.registration_endpoint === "string", `metadata ${JSON.stringify(server)}`);
      const agent = await registerClient(stage, trace, {
        client_name: "Gate Agent",
        redirect_uris: [callback],
        grant_types: ["authorization_code"],
        response_types: ["code"],
      });
      const { verifier, challenge } = await pkce();
      const state = random();
      const query = new URLSearchParams({
        response_type: "code",
        client_id: agent.client_id,
        redirect_uri: callback,
        scope: scopes,
        resource: mcp,
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });
      const { url, consented } = await authorize(browser, `/api/auth/oauth2/authorize?${query}`);
      check(
        consented && url.searchParams.get("state") === state,
        `authorization ended at ${url.href}`,
      );
      const issued = await json(
        await send(
          text(server, "token_endpoint"),
          {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "authorization_code",
              client_id: agent.client_id,
              redirect_uri: callback,
              resource: mcp,
              code: url.searchParams.get("code") ?? "",
              code_verifier: verifier,
            }),
          },
          trace,
        ),
        "token",
      );
      const accessToken = text(issued, "access_token");
      check(
        claims(accessToken).aud === mcp,
        `token audience ${JSON.stringify(claims(accessToken).aud)}`,
      );

      return accessToken;
    },
  );
  await flow.step("the MCP server lists every account operation and calls a tool", async () => {
    const discovered = await json(await rpc(token, "server/discover"), "server/discover");
    check(
      field(field(field(discovered, "result"), "capabilities"), "tools") !== undefined,
      `server/discover ${JSON.stringify(discovered).slice(0, 300)}`,
    );
    const listed = field(
      field(await json(await rpc(token, "tools/list"), "tools/list"), "result"),
      "tools",
    );
    const tools = Array.isArray(listed) ? listed.map((tool) => text(tool, "name")) : [];
    check(
      names.every((name) => tools.includes(name)),
      `tools ${tools.join(" ")}, operations ${names.join(" ")}`,
    );
    const called = await json(
      await rpc(token, "tools/call", { name: "listSessions", arguments: {} }),
      "tools/call listSessions",
    );
    const sessions = field(field(field(called, "result"), "structuredContent"), "sessions");
    check(
      Array.isArray(sessions) && sessions.length === 1,
      `listSessions ${JSON.stringify(called).slice(0, 300)}`,
    );
  });
  await flow.step("a tool outside the approved scopes asks for them", async () => {
    const refused = await rpc(token, "tools/call", { name: "revokeApp", arguments: { id: "app" } });
    check(
      refused.status === 403 &&
        refused.headers
          .get("www-authenticate")
          ?.includes('error="insufficient_scope", scope="apps:revoke"'),
      `revokeApp: HTTP ${refused.status} ${refused.headers.get("www-authenticate")}`,
    );
  });
  await flow.step("the account deletes", () => deleteAccount(account));
}
