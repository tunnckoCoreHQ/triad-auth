import { z } from "zod";

import { triadDatabase } from "../better-auth/database";
import type { TriadEnv } from "../better-auth/env";
import { WalletBrokerError } from "../better-auth/wallet";
import { execute } from "./actions";
import { authenticate, permit } from "./authorize";
import type { AccountContext } from "./credentials";
import { createIssuer, type IssuerAuth } from "./issuer";
import { openApiDocument } from "./openapi";
import { base, inputFor, match, type Operation, operations, pathParameters } from "./operations";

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

const rpc = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});
const call = z.object({ name: z.string(), arguments: z.unknown().optional() });

const tools = operations.map((operation) => ({
  name: operation.name,
  description: `${operation.name} requires ${operation.scope}${
    "fresh" in operation ? " and a sign-in within the last 5 minutes" : ""
  }`,
  inputSchema: z.toJSONSchema(inputFor(operation)),
  annotations: {
    readOnlyHint: operation.method === "GET",
    destructiveHint: operation.method === "DELETE",
  },
}));

async function callTool(
  context: AccountContext,
  operation: Operation,
  input: Record<string, unknown>,
) {
  const names = pathParameters(operation);
  const parameters = Object.fromEntries(names.map((name) => [name, String(input[name])]));
  const body = Object.fromEntries(Object.entries(input).filter(([key]) => !names.includes(key)));

  return run(context, operation, parameters, body);
}

async function mcp(request: Request, context: AccountContext) {
  const message = rpc.safeParse(await request.json().catch(() => null));
  if (!message.success) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } },
      { status: 400 },
    );
  }
  const { id, method, params } = message.data;
  if (id === undefined) {
    return new Response(null, { status: 202 });
  }
  const result = (value: unknown) => Response.json({ jsonrpc: "2.0", id, result: value });
  const error = (code: number, detail: string) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message: detail } });
  switch (method) {
    case "initialize": {
      return result({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "triad-account", version: "1.0.0" },
      });
    }
    case "ping": {
      return result({});
    }
    case "tools/list": {
      return result({ tools });
    }
    case "tools/call": {
      const parsed = call.safeParse(params);
      if (!parsed.success) {
        return error(-32602, "Invalid tool call");
      }
      const operation = operations.find((op) => op.name === parsed.data.name);
      if (!operation) {
        return error(-32602, "Unknown tool");
      }
      const input = inputFor(operation).safeParse(parsed.data.arguments ?? {});
      if (!input.success) {
        return error(-32602, "Invalid tool arguments");
      }

      const response = await callTool(context, operation, input.data);
      if (!response.ok) {
        return response;
      }
      return result({ content: [{ type: "text", text: (await response.text()) || "Done" }] });
    }
    default: {
      return error(-32601, "Method not found");
    }
  }
}

async function authorized(
  request: Request,
  env: TriadEnv,
  auth: IssuerAuth,
  handle: (context: AccountContext) => Promise<Response>,
) {
  const db = triadDatabase(env.DB);
  const principal = await authenticate(request, env.AUTH_ORIGIN, db);
  if (principal instanceof Response) {
    return principal;
  }

  return handle({ db, env, principal, issuer: createIssuer(auth, env, db, request, principal) });
}

async function route(request: Request, env: TriadEnv, auth: IssuerAuth) {
  const { pathname } = new URL(request.url);
  if (pathname === `${base}/openapi.json` && request.method === "GET") {
    return openApiDocument(env);
  }
  if (pathname === `${base}/mcp`) {
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    }
    return authorized(request, env, auth, (context) => mcp(request, context));
  }

  const target = match(request.method, pathname);
  if (!target) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  return authorized(request, env, auth, async (context) => {
    const body = "input" in target.operation ? await request.json().catch(() => undefined) : {};

    return run(context, target.operation, target.parameters, body);
  });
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
