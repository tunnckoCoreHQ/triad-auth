import type { AccountScope } from "identity/account-scopes";
import type { OptionalDisclosureScope } from "identity/disclosures";

export const PROFILE_TEXT = {
  email: ["Email", "your address and whether it is verified"],
  handle: ["Username", "the handle on your sign-in source"],
  name: ["Name", "the display name on your sign-in source"],
  avatar: ["Picture", "the profile image on your sign-in source"],
  wallet: ["Wallet", "one wallet address of this account, chosen by you"],
  chains: ["EVM chains", "every chain where this wallet has signed in"],
  chain_id: ["Current EVM chain", "the chain used for this sign-in"],
  cred: ["Passkey ID", "the credential ID of this passkey"],
  pubkey: ["Passkey public key", "as a public JWK"],
  cosekey: ["Passkey COSE key", "the registered COSE key"],
  owner_name: ["Agent owner", "the name of the person who owns this agent"],
  owner_email: ["Agent owner email", "the email address of the person who owns this agent"],
} as const satisfies Record<OptionalDisclosureScope, readonly [string, string]>;

// Each scope reads as a clause under its area, so related scopes share one line on consent.
export const ACCOUNT_PERMISSION_TEXT = {
  "sessions:read": ["Sessions", "list them"],
  "sessions:revoke": ["Sessions", "sign you out of any of them"],
  "apps:read": ["Connected apps", "list them and their permissions"],
  "apps:revoke": ["Connected apps", "remove their access"],
  "passkeys:read": ["Passkeys", "list them"],
  "passkeys:write": [
    "Passkeys",
    "attach ones that can sign in to this account, remove them, and turn on their wallets",
  ],
  "wallets:read": ["Wallets", "list them and the one each app sees"],
  "wallets:write": [
    "Wallets",
    "attach ones that can sign in to this account, remove them, and change the one each app sees",
  ],
  "account:delete": ["Account", "delete it and its data, after a fresh sign-in"],
} as const satisfies Record<AccountScope, readonly [string, string]>;

export function permissionLines(scopes: readonly AccountScope[]): Array<[string, string]> {
  const lines = new Map<string, string[]>();
  for (const scope of scopes) {
    const [area, clause] = ACCOUNT_PERMISSION_TEXT[scope];
    lines.set(area, [...(lines.get(area) ?? []), clause]);
  }

  return [...lines].map(([area, clauses]) => [area, clauses.join("; ")]);
}
