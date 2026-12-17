import type { BetterAuthPlugin, HookEndpointContext } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { expireCookie, parseCookies } from "better-auth/cookies";
import { inArray } from "drizzle-orm";
import * as z from "zod";

import { type TriadDatabase, triadDatabase } from "../database";
import { user as userTable } from "../drizzle-schema";
import type { TriadEnv } from "../env";
import { openProfileEncryptedData } from "./profile";
import { walletAccountAddresses } from "./siwx";
import { isWalletProvider } from "./subjects";

const deviceAccounts = z.array(
  z.looseObject({
    session: z.looseObject({ token: z.string() }),
    user: z.looseObject({ id: z.string() }),
  }),
);

type AccountRow = Pick<
  typeof userTable.$inferSelect,
  "id" | "provider" | "keySourceId" | "encryptedData"
>;

// A short name to tell accounts apart: a handle, the first part of an email, an address or a key.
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
  return profile.profileHandle ?? profile.profileEmail?.split("@", 1)[0];
}

async function accountLabels(env: TriadEnv, accountSubs: string[]) {
  const database = triadDatabase(env.DB);
  const rows = await database
    .select({
      id: userTable.id,
      provider: userTable.provider,
      keySourceId: userTable.keySourceId,
      encryptedData: userTable.encryptedData,
    })
    .from(userTable)
    .where(inArray(userTable.id, accountSubs));

  return new Map(
    await Promise.all(
      rows.map(async (row) => {
        const label = await accountLabel(env, database, row).catch(() => undefined);

        return [row.id, label] as const;
      }),
    ),
  );
}

// The multi-session plugin lists the accounts that have a cookie of their own. It never drops the
// cookie of an ended session, and the active account can be without one. This repairs both, and
// names each account for the browser that holds its cookie.
export function createDeviceSessions(env: TriadEnv) {
  return {
    id: "triad-device-sessions",
    hooks: {
      after: [
        {
          matcher: (context: HookEndpointContext) =>
            context.path === "/multi-session/list-device-sessions",
          handler: createAuthMiddleware(async (ctx) => {
            const listed = deviceAccounts.safeParse(ctx.context.returned);
            if (!listed.success) {
              return;
            }

            const accounts = listed.data;
            const { name, attributes } = ctx.context.authCookies.sessionToken;
            const accountCookie = (token: string) => `${name}_multi-${token.toLowerCase()}`;
            const live = new Set(accounts.map(({ session }) => accountCookie(session.token)));
            for (const cookie of parseCookies(ctx.headers?.get("cookie") ?? "").keys()) {
              if (cookie.startsWith(accountCookie("")) && !live.has(cookie)) {
                expireCookie(ctx, { name: cookie, attributes });
              }
            }

            const active = await getSessionFromCtx(ctx);
            if (active && !accounts.some(({ user }) => user.id === active.user.id)) {
              const { token } = active.session;
              await ctx.setSignedCookie(
                accountCookie(token),
                token,
                ctx.context.secret,
                attributes,
              );
              accounts.unshift(active);
            }
            if (!accounts.length) {
              return;
            }

            const labels = await accountLabels(
              env,
              accounts.map(({ user }) => user.id),
            );

            return ctx.json(
              accounts.map((account) => ({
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
