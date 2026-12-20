# Triad Auth

Triad is an OAuth and OpenID Connect issuer for people and agents. The [docs](https://triad-auth.wgw.lol/docs) explain how to sign in users, request scopes, approve devices, sign in agents with a key, and use the account API and its MCP tools.

## Layout

| Path | What it is |
| --- | --- |
| `apps/site` | One Worker: the landing page, docs and legal pages, and the issuer. The issuer serves Better Auth at `/api/auth`, the account API and MCP at `/api/account`, and wallet requests at `/api/wallet`. |
| `apps/accounts` | A second Worker and OAuth client: every interactive screen and the account dashboard. |
| `packages/identity` | Identity Sources, scopes and passkey usernames, shared by both apps. |
| `packages/wallets` | Wallet profiles and signatures, shared by both apps. |
| `packages/verify` | The live verification that CI runs against a deployed stage. |
| `alchemy.run.ts` | The Workers, domains and D1 database of each stage. |

## Stages

| Stage     | Site and issuer                   | Accounts                              |
| --------- | --------------------------------- | ------------------------------------- |
| `prod`    | `triad-auth.wgw.lol`              | `app.triad-auth.wgw.lol`              |
| `nightly` | `nightly.triad-auth.wgw.lol`      | `app.nightly.triad-auth.wgw.lol`      |
| `pr-N`    | `pr-N.nightly.triad-auth.wgw.lol` | `app.pr-N.nightly.triad-auth.wgw.lol` |

Depot CI deploys each stage:

- **Pull request:** `check`, `test`, a preview with its own database, then `verify` against that preview. All four are required, and pull requests merge through the merge queue. A pull request that changes only docs, CI files or Markdown files skips `verify`.
- **Merge to `master`:** deploys nightly, then runs `verify` against it. A pass adds a comment to the merged pull request. A failure shows its report in the failed check.
- **Release pull request:** merging it tags the version and deploys production from that tag. Production moves to this repository with the first release ([#11](https://github.com/tunnckoCoreHQ/triad-auth/issues/11)).

The `verify` job drives the stage in headless Chromium with virtual passkeys and deletes every account it makes. It screenshots each screen on a phone and on a desktop. The screenshots appear in its comments through the `VERIFY_COMMENT_TOKEN` secret, because GitHub accepts image uploads only from a personal token.

## Develop

```sh
pnpm install
pnpm check
pnpm test
pnpm build
```

Installing needs access to the `@tunnckocore` packages on `npm.wgw.lol`. The site build links to production Accounts unless `PUBLIC_ACCOUNTS_ORIGIN` names another.
