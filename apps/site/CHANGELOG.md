# triad-auth

## 0.2.0

### Minor Changes

- 48499ce: Accounts is now the one place to sign in, approve apps and devices, sign with a wallet, and manage an account. The issuer serves only its API, the landing page and the docs.
- 6bcb3d6: Accounts is a dashboard. The account menu and the sign-out button are in the header, and switching accounts stays on the page. Apps, sessions, passkeys and wallets have a page each, and the overview links to every app, passkey and wallet that it lists.

  Each app has a page. It shows what the app sees and can do, when you approved it, your ID in it, and which wallet it gets.

  Each passkey wallet has a page. It shows the EVM, Solana and Bitcoin addresses for any wallet number. These are the wallets that all apps of the account share. The wallet request screen keeps its technical details behind "Details".

- 6bcb3d6: Each session shows its browser and system, such as "Chrome on Android". Triad stores only that name, never the IP address or the full user agent. In the account API, `device` replaces `userAgent` and `ipAddress`.
- 6bcb3d6: Disable the wallet of a passkey, in Accounts or with `disableWalletCapability`. Apps can no longer ask for it, and the passkey still signs in. Enabling the wallet again gives the same addresses.
- 6bcb3d6: End several sessions at once. The sessions page can end the ones you select, or all others. `revokeOtherSessions` ends every session except the one that issued the token.
- cd3477d: The account MCP server speaks MCP revision 2026-07-28 through the official TypeScript SDK: no sessions, `server/discover`, structured tool output and cache hints. It is now a Protected Resource of its own at `/api/account/mcp`, starts clients with the read scopes, and answers a missing scope or an old sign-in with a challenge the client can step up from.

  Every account operation is an MCP tool, and any client the Account Holder approves can hold `passkeys:write` and `wallets:write`. In Accounts, WebMCP agents can use every control the person can.

- ebbc5b8: Other apps can use Triad as the authorization server of their MCP servers. An app registers the URL of its MCP server at `/api/auth/oauth2/resources`. Triad registers it when the server's protected resource metadata names Triad, and then issues tokens with that URL as their audience to any MCP client. These tokens carry only Disclosure Scopes.
- 47f55b4: Accounts names each signed-in account, so you can tell two from the same provider apart. Wallets finish a sign-in when you add or switch accounts. Long IDs are short and have a copy button. GitHub and Google always ask which account to use.
- 6bcb3d6: New passkeys use ML-DSA, a post-quantum signature, when the device or password manager supports it. Other devices keep using P-256. The sign-in page and the passkeys page let you choose the key type. The passkeys page and `listPasskeys` show the algorithm of each passkey. The `pubkey` claim of an ML-DSA passkey is a JWK with `kty: "AKP"`.
- 32b23c7: Nightly and pull request previews show their stage in the header of the site and Accounts.

### Patch Changes

- bafd9a6: The Accounts app builds its screens from shadcn components on UI SDK. The screens look the same. A browser agent can now follow the links on the sign-in, Consent and Wallet Authorization screens, as it already could on the account pages.
- aa2565a: Sign-in no longer fails at random. A request that ended before the issuer had started could break every later sign-in request on the same server.
- d7dec20: Sign-ins through Accounts no longer fail in busy minutes. Accounts lets the issuer keep its client metadata for 5 minutes. Before, the issuer fetched it again for every sign-in and refused sign-ins after 30 fetches in a minute.
- fcca76a: The issuer runs next to its database, so sign-in and the account page are faster.
- 6bcb3d6: Every account signed in on a browser is listed again, also after you deleted others. Deleting an account, ending its session and signing out now remove it from the browser. Sign out ends the Triad session of that account instead of clearing one tab.

  Rate limits count the requests of one minute. Before, a steady visitor reached the limit at any pace.

- 652c32c: Nightly has a [GitHub release](https://github.com/tunnckoCoreHQ/triad-auth/releases/tag/nightly) that lists every change since the last stable version.
- 6bcb3d6: Passkeys from the 1Password extension can hold a wallet. The extension returns the PRF result as a plain array, which Triad refused.
- 6bcb3d6: Accounts no longer asks to sign in again after 5 minutes. The sign-in lasts 7 days, and Accounts now renews its access in the background. A new tab opens the account directly.
- 6bcb3d6: A tab that stays open during a deploy loads the new version by itself instead of showing an error.
