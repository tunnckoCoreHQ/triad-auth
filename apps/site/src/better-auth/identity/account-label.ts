import type { BetterAuthPlugin, HookEndpointContext } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { inArray } from "drizzle-orm";
import * as z from "zod";

import { type TriadDatabase, triadDatabase } from "../database";
import { user as userTable } from "../drizzle-schema";
import type { TriadEnv } from "../env";
import { openProfileEncryptedData } from "./profile";
import { walletAccountAddresses } from "./siwx";
import { isWalletProvider } from "./subjects";

const deviceAccounts = z.array(z.looseObject({ user: z.looseObject({ id: z.string() }) }));

type AccountRow = Pick<
  typeof userTable.$inferSelect,
  "id" | "provider" | "keySourceId" | "encryptedData"
>;

// The name a person knows an account by: an email, a handle, an address or a key.
async function accountLabel(env: TriadEnv, database: TriadDatabase, account: AccountRow) {
  if (isWalletProvider(account.provider)) {
    return (await walletAccountAddresses(database, account.id))[0];
  }
  if (account.provider === "key") {
    return account.keySourceId ?? undefined;
  }
  if (!account.encryptedData) {
    return undefined;
  }

  const profile = await openProfileEncryptedData(
    env.ENCRYPTION_SECRETS,
    account.id,
    account.encryptedData,
  );
  const handle =
    profile.profileHandle && account.provider !== "passkey"
      ? `@${profile.profileHandle}`
      : profile.profileHandle;
  const emailFirst = account.provider === "google" || account.provider === "agentid";

  return emailFirst ? (profile.profileEmail ?? handle) : (handle ?? profile.profileEmail);
}

// Only the browser that holds the signed session cookie of an account receives its label.
export function createAccountLabels(env: TriadEnv) {
  return {
    id: "triad-account-labels",
    hooks: {
      after: [
        {
          matcher: (context: HookEndpointContext) =>
            context.path === "/multi-session/list-device-sessions",
          handler: createAuthMiddleware(async (ctx) => {
            const listed = deviceAccounts.safeParse(ctx.context.returned);
            if (!listed.success || listed.data.length === 0) {
              return;
            }

            const database = triadDatabase(env.DB);
            const rows = await database
              .select({
                id: userTable.id,
                provider: userTable.provider,
                keySourceId: userTable.keySourceId,
                encryptedData: userTable.encryptedData,
              })
              .from(userTable)
              .where(
                inArray(
                  userTable.id,
                  listed.data.map(({ user }) => user.id),
                ),
              );
            const labels = new Map(
              await Promise.all(
                rows.map(async (row) => {
                  const label = await accountLabel(env, database, row).catch(() => undefined);

                  return [row.id, label] as const;
                }),
              ),
            );

            return ctx.json(
              listed.data.map((account) => ({
                ...account,
                user: { ...account.user, label: labels.get(account.user.id) ?? null },
              })),
            );
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
