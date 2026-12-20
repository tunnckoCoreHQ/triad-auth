# Triad Auth

Triad is an OAuth and OpenID Connect issuer for people and agents. Each token names the Triad Account three ways: `pairwise_sub` for one client, `account_sub` for every client, and `provider_sub` for the Identity Source. Read the [docs](https://triad-auth.wgw.lol/docs) to sign in users, request scopes, run device authorization, sign in agents with a key, and call the account API or its MCP tools.

## Apps

| App | Path | Serves |
| --- | --- | --- |
| Site and issuer | `apps/site` | One Worker. `blume build` makes its static assets: the landing page, docs at `/docs`, terms and privacy. `src/index.ts` serves Better Auth under `/api/auth`, the wallet broker under `/api/wallet` and the account API under `/api/account`. It answers credentialed browser requests only from the stage's Accounts origin |
| Accounts | `apps/accounts` | Every interactive screen: sign-in, account selection, consent, device approval and wallet authorization. It is also the OAuth client where an Account Holder manages Triad Sessions, connected apps, passkeys, wallets and the account |

Both apps use `packages/wallets` for wallet profiles and signatures.

## Stages

| Stage     | Site and issuer                   | Accounts                              |
| --------- | --------------------------------- | ------------------------------------- |
| `prod`    | `triad-auth.wgw.lol`              | `app.triad-auth.wgw.lol`              |
| `nightly` | `nightly.triad-auth.wgw.lol`      | `app.nightly.triad-auth.wgw.lol`      |
| `pr-N`    | `pr-N.nightly.triad-auth.wgw.lol` | `app.pr-N.nightly.triad-auth.wgw.lol` |

`alchemy.run.ts` declares the Workers, domains and D1 database of each stage. Depot CI runs the checks and deploys a preview for each pull request from this repository. A push to `master` deploys nightly. Merging the Changesets release pull request tags the version and deploys production from that tag.

The live verification in `verify` proves that a deployed stage works end to end. It drives the site, Accounts and the issuer in headless Chromium with virtual passkeys, deletes every account it makes, and fails on any failed step. A `/verify` comment on a pull request runs it against the preview, and its result sets the required `Live verification` status and comes back as a comment with a screenshot of each step. After each merge, it runs against nightly and reports to the merged pull request. GitHub lets only a user token attach images, so the comment job uses the `VERIFY_COMMENT_TOKEN` secret of Depot CI. That job runs only the code of `master`.

## Develop

```sh
pnpm install
pnpm check
pnpm test
pnpm build
```

Installing needs access to the `@tunnckocore` packages on `npm.wgw.lol`. The site build reads `PUBLIC_ACCOUNTS_ORIGIN` for its Sign in links and docs URLs, and defaults to production Accounts.
