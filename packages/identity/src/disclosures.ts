import type { AuthenticationProvider } from "./sources";

export const OPTIONAL_DISCLOSURE_SCOPES = [
  "email",
  "handle",
  "name",
  "avatar",
  "wallet",
  "chains",
  "chain_id",
  "cred",
  "pubkey",
  "cosekey",
  "owner_name",
  "owner_email",
] as const;
export const DISCLOSURE_SCOPES = ["openid", ...OPTIONAL_DISCLOSURE_SCOPES] as const;

export type DisclosureScope = (typeof DISCLOSURE_SCOPES)[number];
export type OptionalDisclosureScope = (typeof OPTIONAL_DISCLOSURE_SCOPES)[number];

export const DISCLOSURE_CLAIMS = {
  openid: ["pairwise_sub", "account_sub", "provider_sub"],
  email: ["email", "email_verified"],
  handle: ["preferred_username"],
  name: ["name"],
  avatar: ["picture"],
  wallet: ["wallet"],
  chains: ["chains"],
  chain_id: ["chain_id"],
  cred: ["cred"],
  pubkey: ["pubkey"],
  cosekey: ["cosekey"],
  owner_name: ["owner_name"],
  owner_email: ["owner_email", "owner_email_verified"],
} as const satisfies Record<DisclosureScope, readonly string[]>;

export type DisclosureClaim = (typeof DISCLOSURE_CLAIMS)[DisclosureScope][number];

export const PROVIDER_DISCLOSURE_SCOPES = {
  google: ["email", "name", "avatar", "wallet"],
  github: ["email", "handle", "name", "avatar", "wallet"],
  twitter: ["handle", "name", "avatar", "wallet"],
  agentid: ["email", "handle", "name", "owner_name", "owner_email", "wallet"],
  evm: ["wallet", "chains", "chain_id"],
  sol: ["wallet"],
  btc: ["wallet"],
  key: [],
  passkey: ["handle", "cred", "pubkey", "cosekey", "wallet"],
} as const satisfies Record<AuthenticationProvider, readonly OptionalDisclosureScope[]>;

export function isDisclosureScope(value: unknown): value is DisclosureScope {
  return DISCLOSURE_SCOPES.some((scope) => scope === value);
}

export function providerSupportsDisclosureScope(
  provider: AuthenticationProvider,
  scope: string,
): boolean {
  return (
    scope === "openid" ||
    PROVIDER_DISCLOSURE_SCOPES[provider].some((supported) => supported === scope)
  );
}
