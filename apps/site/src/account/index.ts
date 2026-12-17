import { z } from "zod";

import { accountsOrigin } from "../better-auth/auth";
import { triadDatabase } from "../better-auth/database";
import type { TriadEnv } from "../better-auth/env";
import { WalletBrokerError } from "../better-auth/wallet";
import { execute } from "./actions";
import { authenticate, permit, type ProtectedResource, protectedResource } from "./authorize";
import type { AccountContext } from "./credentials";
import { createIssuer, type IssuerAuth } from "./issuer";
import { serveMcp } from "./mcp";
import { openApiDocument } from "./openapi";
import { base, match, mcpPath, type Operation } from "./operations";

async function run(
  context: AccountContext,
  operation: Operation,
  parameters: Record<string, string>,
  body: unknown,
) {
  const refusal = permit(context.principal, operation);
  if (refusal) {
    return refusal;
  }

  try {
    return await execute(context, operation, parameters, body);
  } catch (reason) {
    if (reason instanceof z.ZodError) {
      return Response.json({ error: "invalid_request" }, { status: 400 });
    }
    if (reason instanceof WalletBrokerError) {
      return Response.json(
        { error: reason.code, message: reason.message },
        { status: reason.status },
      );
    }
    throw reason;
  }
}

async function authorized(
  request: Request,
  env: TriadEnv,
  auth: IssuerAuth,
  resource: ProtectedResource,
  handle: (context: AccountContext) => Promise<Response>,
) {
  const db = triadDatabase(env.DB);
  const principal = await authenticate(request, resource, db);
  if (principal instanceof Response) {
    return principal;
  }

  return handle({ db, env, principal, issuer: createIssuer(auth, env, db, request, principal) });
}

// Streamable HTTP servers refuse a browser Origin they do not serve (DNS rebinding).
function refusedOrigin(request: Request, env: TriadEnv) {
  const origin = request.headers.get("origin");
  if (
    !origin ||
    origin === new URL(env.AUTH_ORIGIN).origin ||
    origin === accountsOrigin(env.AUTH_ORIGIN)
  ) {
    return undefined;
  }

  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Origin not allowed" } },
    { status: 403 },
  );
}

async function route(request: Request, env: TriadEnv, auth: IssuerAuth) {
  const { pathname } = new URL(request.url);
  if (pathname === `${base}/openapi.json` && request.method === "GET") {
    return openApiDocument(env);
  }
  if (pathname === mcpPath) {
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    }
    const originRefusal = refusedOrigin(request, env);
    if (originRefusal) {
      return originRefusal;
    }

    const resource = protectedResource(env.AUTH_ORIGIN, mcpPath);
    return authorized(request, env, auth, resource, (context) =>
      serveMcp(request, context.principal, (operation, parameters, body) =>
        run(context, operation, parameters, body),
      ),
    );
  }

  const target = match(request.method, pathname);
  if (!target) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  return authorized(
    request,
    env,
    auth,
    protectedResource(env.AUTH_ORIGIN, base),
    async (context) => {
      const body = "input" in target.operation ? await request.json().catch(() => undefined) : {};

      return run(context, target.operation, target.parameters, body);
    },
  );
}

export async function handleAccountRequest(
  request: Request,
  env: TriadEnv,
  auth: IssuerAuth,
): Promise<Response> {
  const response = await route(request, env, auth);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
