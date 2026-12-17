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
      device: z.string().nullable(),
    }),
  ),
});
const apps = z.object({
  apps: z.array(
    z.object({
      id,
      name: z.string(),
      pairwiseSub: z.string(),
      scopes: z.array(z.string()),
      approvedAt: z.iso.datetime(),
    }),
  ),
});
const passkeys = z.object({
  passkeys: z.array(
    z.object({
      id,
      name: z.string().nullable(),
      algorithm: z.string(),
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
    summary: "List where the account is signed in",
    method: "GET",
    path: "/sessions",
    scope: "sessions:read",
    status: 200,
    output: sessions,
  },
  {
    name: "revokeSession",
    summary: "End one session and delete the tokens it issued",
    method: "DELETE",
    path: "/sessions/{id}",
    scope: "sessions:revoke",
    status: 204,
  },
  {
    name: "revokeOtherSessions",
    summary: "End every session except the one that issued the token",
    method: "DELETE",
    path: "/sessions",
    scope: "sessions:revoke",
    status: 204,
  },
  {
    name: "listApps",
    summary: "List the connected apps and their permissions",
    method: "GET",
    path: "/apps",
    scope: "apps:read",
    status: 200,
    output: apps,
  },
  {
    name: "revokeApp",
    summary: "Remove the access of one app",
    method: "DELETE",
    path: "/apps/{id}",
    scope: "apps:revoke",
    status: 204,
  },
  {
    name: "deleteAccount",
    summary: "Permanently delete the account and everything that belongs to it",
    method: "DELETE",
    path: "",
    scope: "account:delete",
    status: 204,
    fresh: true,
  },
  {
    name: "listPasskeys",
    summary: "List the passkeys that sign in to the account",
    method: "GET",
    path: "/passkeys",
    scope: "passkeys:read",
    status: 200,
    output: passkeys,
  },
  {
    name: "createPasskeyOptions",
    summary:
      "Start a passkey registration: returns the WebAuthn creation options and the state for attachPasskey",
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
    summary: "Finish a passkey registration with the WebAuthn response",
    method: "POST",
    path: "/passkeys",
    scope: "passkeys:write",
    status: 201,
    fresh: true,
    input: passkeyName.extend({ response: webAuthnJson, state: passkeyState }),
  },
  {
    name: "removePasskey",
    summary: "Remove a passkey, so it no longer signs in to the account",
    method: "DELETE",
    path: "/passkeys/{id}",
    scope: "passkeys:write",
    status: 204,
  },
  {
    name: "createWalletCapabilityOptions",
    summary:
      "Start to turn on the wallet of a passkey: returns the WebAuthn request options, the PRF salt and the message to sign",
    method: "POST",
    path: "/passkeys/{id}/wallet/options",
    scope: "passkeys:write",
    status: 200,
    fresh: true,
    output: walletCapabilityOptions,
  },
  {
    name: "enableWalletCapability",
    summary:
      "Turn on the wallet of a passkey with the WebAuthn response and the signature of its wallet",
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
    name: "disableWalletCapability",
    summary: "Turn off the wallet of a passkey, so no app can ask for it",
    method: "DELETE",
    path: "/passkeys/{id}/wallet",
    scope: "passkeys:write",
    status: 204,
  },
  {
    name: "listWallets",
    summary: "List the attached wallets and the one each app sees",
    method: "GET",
    path: "/wallets",
    scope: "wallets:read",
    status: 200,
    output: wallets,
  },
  {
    name: "openPasskeyWallet",
    summary:
      "Start to see the wallets of a passkey that all apps share: returns the WebAuthn request options and the PRF salt",
    method: "POST",
    path: "/wallets/passkeys/{id}/options",
    scope: "wallets:read",
    status: 200,
    output: z.object({ options: webAuthnJson, prf_salt: z.string() }),
  },
  {
    name: "createWalletNonce",
    summary: "Get the one-time nonce for the message that attachWallet takes",
    method: "POST",
    path: "/wallets/nonce",
    scope: "wallets:write",
    status: 200,
    output: z.object({ nonce: z.string() }),
  },
  {
    name: "attachWallet",
    summary: "Attach a wallet with a signed message, so it can sign in to the account",
    method: "POST",
    path: "/wallets",
    scope: "wallets:write",
    status: 201,
    fresh: true,
    input: z.object({ message: z.string().min(1), signature: z.string().min(1) }),
  },
  {
    name: "removeWallet",
    summary: "Remove a wallet, so it no longer signs in to the account",
    method: "DELETE",
    path: "/wallets/{id}",
    scope: "wallets:write",
    status: 204,
  },
  {
    name: "shareWallet",
    summary: "Choose the wallet address that one app sees",
    method: "PUT",
    path: "/wallets/shared/{app}",
    scope: "wallets:write",
    status: 204,
    input: z.object({ address: z.string().min(1) }),
  },
] as const satisfies ReadonlyArray<Record<string, unknown> & { scope: AccountScope }>;

export type Operation = (typeof operations)[number];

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
