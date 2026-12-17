import type { AccountScope } from "identity/account-scopes";
import { z } from "zod";

export const base = "/api/account";
export const mcpPath = `${base}/mcp`;
const id = z.string().min(1);
const webAuthnJson = z.looseObject({});
const sessions = z.object({
  sessions: z.array(
    z.object({
      id,
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
      current: z.boolean(),
      userAgent: z.string().nullable(),
      ipAddress: z.string().nullable(),
    }),
  ),
});
const apps = z.object({
  apps: z.array(z.object({ id, name: z.string(), scopes: z.array(z.string()) })),
});
const passkeys = z.object({
  passkeys: z.array(
    z.object({
      id,
      name: z.string().nullable(),
      backedUp: z.boolean(),
      createdAt: z.iso.datetime().nullable(),
      role: z.enum(["identity", "attached"]),
      walletCapable: z.boolean(),
      removable: z.boolean(),
    }),
  ),
  attachable: z.boolean(),
});
const passkeyName = z.object({ name: z.string().trim().min(1).max(100) });
// The state is replayed as a cookie value, so it must not carry cookie syntax.
const passkeyState = z.string().regex(/^[\w%.~-]{1,512}$/);
const walletCapabilityOptions = z.object({
  request_id: z.uuid(),
  options: webAuthnJson,
  prf_salt: z.string(),
  signing_message: z.string(),
  wallet_profile: z.string(),
  account_index: z.int(),
  expires_at: z.iso.datetime(),
});
const wallets = z.object({
  wallets: z.array(
    z.object({
      id,
      address: z.string(),
      family: z.enum(["evm", "sol", "btc"]),
      removable: z.boolean(),
    }),
  ),
  attachable: z.boolean(),
  shared: z.array(z.object({ app: z.string(), name: z.string(), address: z.string().nullable() })),
});

export const operations = [
  {
    name: "listSessions",
    method: "GET",
    path: "/sessions",
    scope: "sessions:read",
    status: 200,
    output: sessions,
  },
  {
    name: "revokeSession",
    method: "DELETE",
    path: "/sessions/{id}",
    scope: "sessions:revoke",
    status: 204,
  },
  { name: "listApps", method: "GET", path: "/apps", scope: "apps:read", status: 200, output: apps },
  { name: "revokeApp", method: "DELETE", path: "/apps/{id}", scope: "apps:revoke", status: 204 },
  {
    name: "deleteAccount",
    method: "DELETE",
    path: "",
    scope: "account:delete",
    status: 204,
    fresh: true,
  },
  {
    name: "listPasskeys",
    method: "GET",
    path: "/passkeys",
    scope: "passkeys:read",
    status: 200,
    output: passkeys,
  },
  {
    name: "createPasskeyOptions",
    method: "POST",
    path: "/passkeys/options",
    scope: "passkeys:write",
    status: 200,
    fresh: true,
    input: passkeyName,
    output: z.object({ options: webAuthnJson, state: passkeyState }),
  },
  {
    name: "attachPasskey",
    method: "POST",
    path: "/passkeys",
    scope: "passkeys:write",
    status: 201,
    fresh: true,
    input: passkeyName.extend({ response: webAuthnJson, state: passkeyState }),
  },
  {
    name: "removePasskey",
    method: "DELETE",
    path: "/passkeys/{id}",
    scope: "passkeys:write",
    status: 204,
  },
  {
    name: "createWalletCapabilityOptions",
    method: "POST",
    path: "/passkeys/{id}/wallet/options",
    scope: "passkeys:write",
    status: 200,
    fresh: true,
    output: walletCapabilityOptions,
  },
  {
    name: "enableWalletCapability",
    method: "POST",
    path: "/passkeys/{id}/wallet",
    scope: "passkeys:write",
    status: 204,
    fresh: true,
    input: z.object({
      request_id: z.uuid(),
      response: webAuthnJson,
      address: z.string().min(1).max(128),
      signature: z.string().min(1).max(2048),
    }),
  },
  {
    name: "listWallets",
    method: "GET",
    path: "/wallets",
    scope: "wallets:read",
    status: 200,
    output: wallets,
  },
  {
    name: "createWalletNonce",
    method: "POST",
    path: "/wallets/nonce",
    scope: "wallets:write",
    status: 200,
    output: z.object({ nonce: z.string() }),
  },
  {
    name: "attachWallet",
    method: "POST",
    path: "/wallets",
    scope: "wallets:write",
    status: 201,
    fresh: true,
    input: z.object({ message: z.string().min(1), signature: z.string().min(1) }),
  },
  {
    name: "removeWallet",
    method: "DELETE",
    path: "/wallets/{id}",
    scope: "wallets:write",
    status: 204,
  },
  {
    name: "shareWallet",
    method: "PUT",
    path: "/wallets/shared/{app}",
    scope: "wallets:write",
    status: 204,
    input: z.object({ address: z.string().min(1) }),
  },
] as const satisfies ReadonlyArray<Record<string, unknown> & { scope: AccountScope }>;

export type Operation = (typeof operations)[number];

// Only the stage's own Accounts client may hold these scopes.
export const accountsOnlyScopes = [
  "passkeys:write",
  "wallets:write",
] as const satisfies readonly AccountScope[];

export function isAccountsOnlyScope(scope: string): boolean {
  return accountsOnlyScopes.some((accountsOnly) => accountsOnly === scope);
}

export function pathParameters(operation: Operation): string[] {
  return [...operation.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name ?? "");
}

export function bodyFor(operation: Operation) {
  return "input" in operation ? operation.input : z.strictObject({});
}

// Tool arguments are the path parameters followed by the body fields.
export function inputFor(operation: Operation) {
  const parameters = Object.fromEntries(pathParameters(operation).map((name) => [name, id]));

  return z.strictObject({ ...parameters, ...bodyFor(operation).shape });
}

export function match(method: string, pathname: string) {
  const actual = pathname.split("/");
  for (const operation of operations) {
    const expected = (base + operation.path).split("/");
    if (method !== operation.method || expected.length !== actual.length) {
      continue;
    }

    const parameters: Record<string, string> = {};
    const matched = expected.every((segment, index) => {
      const value = actual[index] ?? "";
      const name = /^\{(\w+)\}$/.exec(segment)?.[1];
      if (!name) {
        return segment === value;
      }
      try {
        parameters[name] = decodeURIComponent(value);
      } catch {
        return false;
      }

      return parameters[name] !== "";
    });
    if (matched) {
      return { operation, parameters };
    }
  }
}
