# Triad Auth

Triad is an OAuth and OpenID Connect issuer for people and agents. The [docs](https://triad-auth.wgw.lol/docs) explain how to sign in users, request scopes, approve devices, sign in agents with a key, and use the account API and its MCP tools.

## Layout

| Path | What it is |
| --- | --- |
| `apps/site` | One Worker: the landing page, docs and legal pages, and the issuer. The issuer serves Better Auth at `/api/auth`, the account API and MCP at `/api/account`, and wallet requests at `/api/wallet`. |
| `apps/accounts` | A second Worker and OAuth client: every interactive screen and the account dashboard. |
| `packages/identity` | Identity Sources, scopes and passkey usernames, shared by both apps. |
| `packages/wallets` | Wallet profiles and signatures, shared by both apps. |
| `packages/authenticator` | A software WebAuthn authenticator with P-256, ML-DSA and PRF passkeys, for the unit tests and the live verification. |
| `packages/verify` | The live verification that CI runs against a deployed stage, and the screenshots of its screens. |
| `alchemy.run.ts` | The Workers, domains and D1 database of each stage. |

## Stages

| Stage     | Site and issuer                   | Accounts                              |
| --------- | --------------------------------- | ------------------------------------- |
| `prod`    | `triad-auth.wgw.lol`              | `app.triad-auth.wgw.lol`              |
| `nightly` | `nightly.triad-auth.wgw.lol`      | `app.nightly.triad-auth.wgw.lol`      |
| `pr-N`    | `pr-N.nightly.triad-auth.wgw.lol` | `app.pr-N.nightly.triad-auth.wgw.lol` |

Depot CI deploys each stage:

- **Pull request:** `ci / check` and `ci / test`, then `preview / preview` with its own database, then `ci / verify` against that preview. `check`, `test` and `verify` are required. The preview is not, but `verify` fails without it. Only a pull request that changes an app, a package or the docs of the site gets a preview. For tests, CI, release and other repository files, the workflow `preview` does not run, and `verify` is skipped and counts as passed. Closing the pull request deletes the preview. Pull requests merge through the merge queue, which runs `check` and `test` again on the final commit. The label "do not merge" holds a pull request until someone removes it, through the required check `hold / label`. A pull request that changes a screen of the Accounts app or the site also runs the workflow `verify-ui`, which is not required.
- **Merge to `master`:** the workflow `release` deploys nightly, then runs `verify` against it. A pass adds a comment to the merged pull request. A failure shows its report in the failed check, and publishes nothing. A merge that adds a changeset also gets the tag `v<version>-nightly.<date>.<commit count>` and replaces the GitHub release [Nightly](https://github.com/tunnckoCoreHQ/triad-auth/releases/tag/nightly). Then CI updates the release pull request and approves it. No check runs again on `master`, because the merge queue tested the same commit.
- **Release pull request:** runs no checks. Merging it tags the version, deploys only production from that commit, and creates the GitHub release. Production moves to this repository with the first release ([#11](https://github.com/tunnckoCoreHQ/triad-auth/issues/11)).

Each deploy writes a static `/version.json` on the site and on Accounts, with the commit, the channel, the version and the pull request that it serves. The job then reads both from their public addresses and fails when `commit` is not the one that it deployed.

The `verify` job runs its flows at the same time in Node, over HTTP and without a browser: passkey sign-up and sign-in with P-256 and ML-DSA-65, each with and without PRF, wallets, the Key Identity Source, OAuth and device codes, the account API, MCP, sessions, several accounts and token renewal. Its passkeys come from `packages/authenticator`. It deletes every account it makes. A preview has no rate limits, so the flows do not wait; on nightly, a rate-limited request waits as long as the issuer asks.

The `verify-ui` workflow screenshots each screen on a phone and on a desktop in headless Chromium and posts them in a comment of its own. The screenshots appear through the `VERIFY_COMMENT_TOKEN` secret, because GitHub accepts image uploads only from a personal token.

## Develop

```sh
pnpm install
pnpm check
pnpm test
pnpm build
```

Installing needs access to the `@tunnckocore` packages on `npm.wgw.lol`. The site build links to production Accounts unless `PUBLIC_ACCOUNTS_ORIGIN` names another.
