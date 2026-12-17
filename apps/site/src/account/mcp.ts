import { type CallToolResult, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { permit, type Principal } from "./authorize";
import {
  inputFor,
  isAccountsOnlyScope,
  type Operation,
  operations,
  pathParameters,
} from "./operations";

type RunOperation = (
  operation: Operation,
  parameters: Record<string, string>,
  body: unknown,
) => Promise<Response>;

// Accounts calls the HTTP API, so an operation that only Accounts may run is no tool for anyone.
const tools = operations.filter(({ scope }) => !isAccountsOnlyScope(scope));
const SERVER_INFO = { name: "triad-account", version: "1.0.0" };
// The tool list changes only with a deploy and is the same for every caller.
const TOOL_LIST_CACHE = { ttlMs: 60 * 60 * 1000, cacheScope: "public" } as const;
const toolCall = z.object({
  method: z.literal("tools/call"),
  params: z.object({ name: z.string() }),
});

async function toolResult(response: Response): Promise<CallToolResult> {
  const text = await response.text();
  if (!response.ok) {
    return { isError: true, content: [{ type: "text", text: text || response.statusText }] };
  }
  if (!text) {
    return { content: [{ type: "text", text: "Done" }] };
  }

  return { content: [{ type: "text", text }], structuredContent: JSON.parse(text) };
}

function accountServer(run: RunOperation) {
  const server = new McpServer(SERVER_INFO, {
    cacheHints: { "server/discover": TOOL_LIST_CACHE, "tools/list": TOOL_LIST_CACHE },
  });
  for (const operation of tools) {
    const names = pathParameters(operation);
    server.registerTool(
      operation.name,
      {
        description: `${operation.name} requires ${operation.scope}${
          "fresh" in operation ? " and a sign-in within the last 5 minutes" : ""
        }`,
        inputSchema: inputFor(operation),
        ...("output" in operation ? { outputSchema: operation.output } : {}),
        annotations: {
          readOnlyHint: operation.method === "GET",
          destructiveHint: operation.method === "DELETE",
        },
      },
      async (input: Record<string, unknown>) => {
        const parameters = Object.fromEntries(names.map((name) => [name, String(input[name])]));
        const body = Object.fromEntries(
          Object.entries(input).filter(([key]) => !names.includes(key)),
        );

        return toolResult(await run(operation, parameters, body));
      },
    );
  }

  return server;
}

// The SDK reports a tool's own failure inside a 200 result, so the OAuth challenge
// for a tool call is answered first, as the HTTP 401 or 403 a client steps up from.
export async function serveMcp(request: Request, principal: Principal, run: RunOperation) {
  const call = toolCall.safeParse(
    await request
      .clone()
      .json()
      .catch(() => undefined),
  );
  const operation = call.success
    ? tools.find(({ name }) => name === call.data.params.name)
    : undefined;
  const challenge = operation && permit(principal, operation);
  if (challenge) {
    return challenge;
  }

  return createMcpHandler(() => accountServer(run), { responseMode: "json" }).fetch(request);
}
