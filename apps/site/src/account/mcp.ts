import { type CallToolResult, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { accountsOrigin } from "../better-auth/auth";
import { permit, type Principal } from "./authorize";
import { inputFor, type Operation, operations, pathParameters } from "./operations";

type RunOperation = (
  operation: Operation,
  parameters: Record<string, string>,
  body: unknown,
) => Promise<Response>;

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

// What an agent cannot read from the tools: who signs what, and for which host.
function instructions(accounts: string) {
  return [
    `These tools manage one Triad account. A person can do the same at ${accounts}.`,
    `To attach a wallet whose key you hold, call createWalletNonce and sign an EIP-4361 message with the domain ${new URL(accounts).host}, the URI ${accounts}, version 1, that nonce and the current time. A Solana or Bitcoin wallet signs the same format, with "Solana" or "Bitcoin" instead of "Ethereum" and the chain ID 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp or 000000000019d6689c085ae165831e93. Pass the message and the signature to attachWallet.`,
    `A person attaches the wallet in their browser at ${accounts}/#wallets and creates a passkey at ${accounts}/#passkeys. The passkey tools are for an agent with its own WebAuthn authenticator. It must use the origin ${accounts}.`,
  ].join("\n\n");
}

function accountServer(accounts: string, run: RunOperation) {
  const server = new McpServer(SERVER_INFO, {
    instructions: instructions(accounts),
    cacheHints: { "server/discover": TOOL_LIST_CACHE, "tools/list": TOOL_LIST_CACHE },
  });
  for (const operation of operations) {
    const names = pathParameters(operation);
    server.registerTool(
      operation.name,
      {
        description: `${operation.summary}. Needs ${operation.scope}${
          "fresh" in operation ? " and a sign-in within the last 5 minutes" : ""
        }.`,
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
    ? operations.find(({ name }) => name === call.data.params.name)
    : undefined;
  const challenge = operation && permit(principal, operation);
  if (challenge) {
    return challenge;
  }

  const accounts = accountsOrigin(principal.resource.identifier);

  return createMcpHandler(() => accountServer(accounts, run), { responseMode: "json" }).fetch(
    request,
  );
}
