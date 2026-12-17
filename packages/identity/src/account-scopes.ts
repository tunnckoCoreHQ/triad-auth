export const ACCOUNT_SCOPES = [
  "sessions:read",
  "sessions:revoke",
  "apps:read",
  "apps:revoke",
  "account:delete",
  "passkeys:read",
  "passkeys:write",
  "wallets:read",
  "wallets:write",
] as const;
export type AccountScope = (typeof ACCOUNT_SCOPES)[number];

export function isAccountScope(value: unknown): value is AccountScope {
  return ACCOUNT_SCOPES.some((scope) => scope === value);
}
