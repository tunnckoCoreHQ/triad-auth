import {
  DISCLOSURE_CLAIMS,
  DISCLOSURE_SCOPES,
  type DisclosureClaim,
  type DisclosureScope,
  PROVIDER_DISCLOSURE_SCOPES,
  providerSupportsDisclosureScope,
} from "identity/disclosures";
import type { AuthenticationProvider } from "identity/sources";

export * from "identity/disclosures";
export type DisclosureProvider = AuthenticationProvider;

export const PROVIDER_UPSTREAM_SCOPE_MAP = {
  google: {
    openid: ["openid"],
    email: ["email"],
    handle: [],
    name: ["profile"],
    avatar: ["profile"],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  github: {
    openid: [],
    email: ["user:email"],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  twitter: {
    openid: ["tweet.read", "users.read"],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  agentid: {
    openid: ["openid"],
    email: ["email"],
    handle: ["profile"],
    name: ["profile"],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: ["owner_profile"],
    owner_email: ["owner_email"],
  },
  evm: {
    openid: [],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  sol: {
    openid: [],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  btc: {
    openid: [],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  key: {
    openid: [],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
  passkey: {
    openid: [],
    email: [],
    handle: [],
    name: [],
    avatar: [],
    wallet: [],
    chains: [],
    chain_id: [],
    cred: [],
    pubkey: [],
    cosekey: [],
    owner_name: [],
    owner_email: [],
  },
} as const satisfies Record<DisclosureProvider, Record<DisclosureScope, readonly string[]>>;

export function canonicalDisclosureScopes(requested: readonly string[] = []): DisclosureScope[] {
  if (requested.length === 0) {
    return ["openid"];
  }

  const uniqueRequested = new Set(requested);
  if (uniqueRequested.size !== requested.length) {
    throw new Error("duplicate disclosure scopes are not allowed");
  }
  for (const scope of requested) {
    if (!DISCLOSURE_SCOPES.some((supported) => supported === scope)) {
      throw new Error(`unsupported disclosure scope: ${scope}`);
    }
  }
  if (!uniqueRequested.has("openid")) {
    throw new Error("the openid scope is mandatory");
  }

  return DISCLOSURE_SCOPES.filter((scope) => uniqueRequested.has(scope));
}

export function claimsForDisclosureScopes(scopes: readonly DisclosureScope[]): DisclosureClaim[] {
  return scopes.flatMap((scope) => [...DISCLOSURE_CLAIMS[scope]]);
}

export function validateProviderDisclosureScopes(
  provider: DisclosureProvider,
  scopes: readonly DisclosureScope[],
): void {
  for (const scope of scopes) {
    if (!providerSupportsDisclosureScope(provider, scope)) {
      throw new Error(`${provider} does not support the ${scope} disclosure scope`);
    }
  }
}

export function upstreamScopesForProvider(
  provider: DisclosureProvider,
  scopes: readonly DisclosureScope[],
): string[] {
  validateProviderDisclosureScopes(provider, scopes);
  const canonicalScopes = DISCLOSURE_SCOPES.filter((scope) => scopes.includes(scope));

  return [
    ...new Set(canonicalScopes.flatMap((scope) => PROVIDER_UPSTREAM_SCOPE_MAP[provider][scope])),
  ];
}
