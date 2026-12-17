# triad-auth

## 0.2.0

### Minor Changes

- 48499ce: Accounts is now the one place to sign in, approve apps and devices, sign with a wallet, and manage an account. The issuer serves only its API, the landing page and the docs.
- cd3477d: The account MCP server speaks MCP revision 2026-07-28 through the official TypeScript SDK: no sessions, `server/discover`, structured tool output and cache hints. It is now a Protected Resource of its own at `/api/account/mcp`, starts clients with the read scopes, and answers a missing scope or an old sign-in with a challenge the client can step up from.

  Every account operation is an MCP tool, and any client the Account Holder approves can hold `passkeys:write` and `wallets:write`. In Accounts, WebMCP agents can use every control the person can.

- 47f55b4: Accounts names each signed-in account, so you can tell two from the same provider apart. Wallets finish a sign-in when you add or switch accounts. Long IDs are short and have a copy button. GitHub and Google always ask which account to use.
- 32b23c7: Nightly and pull request previews show their stage in the header of the site and Accounts.

### Patch Changes

- aa2565a: Sign-in no longer fails at random. A request that ended before the issuer had started could break every later sign-in request on the same server.
- fcca76a: The issuer runs next to its database, so sign-in and the account page are faster.
