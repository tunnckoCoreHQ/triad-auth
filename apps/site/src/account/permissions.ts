import type { AccountScope } from "identity/account-scopes";

export const accountPermissions = {
  "sessions:read": "List your signed-in sessions.",
  "sessions:revoke": "Sign you out of individual sessions.",
  "apps:read": "List your connected apps and their permissions.",
  "apps:revoke": "Remove access for connected apps.",
  "account:delete": "Permanently delete your Triad account and its data after a fresh sign-in.",
  "passkeys:read": "List the passkeys that sign in to your account.",
  "passkeys:write":
    "Attach and remove passkeys, and turn on wallets for them, after a fresh sign-in.",
  "wallets:read": "List your attached wallets and which wallet each app sees.",
  "wallets:write":
    "Attach and remove wallets after a fresh sign-in, and pick the wallet each app sees.",
} satisfies Record<AccountScope, string>;
