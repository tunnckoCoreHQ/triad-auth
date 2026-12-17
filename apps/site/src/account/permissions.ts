import type { AccountScope } from "identity/account-scopes";

export const accountPermissions = {
  "sessions:read": "List your signed-in sessions.",
  "sessions:revoke": "Sign you out of individual sessions.",
  "apps:read": "List your connected apps and their permissions.",
  "apps:revoke": "Remove access for connected apps.",
  "account:delete": "Permanently delete your Triad account and its data after a fresh sign-in.",
  "passkeys:read": "List the passkeys that sign in to your account.",
  "passkeys:write":
    "Attach passkeys that can sign in to your account, remove them, and turn on their wallets.",
  "wallets:read": "List your attached wallets and which wallet each app sees.",
  "wallets:write":
    "Attach wallets that can sign in to your account, remove them, and pick the one each app sees.",
} satisfies Record<AccountScope, string>;
