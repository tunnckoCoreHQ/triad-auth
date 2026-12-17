import { and, type AnyColumn, eq, gt, inArray, ne, or, type SQL } from "drizzle-orm";

import type { TriadDatabase } from "../better-auth/database";
import {
  deviceCode,
  keyEvent,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  session,
  user,
  walletDisclosure,
  walletRequest,
} from "../better-auth/drizzle-schema";
import { pairwiseSubject } from "../better-auth/identity/subjects";
import { scopes } from "./authorize";
import {
  type AccountContext,
  attachPasskey,
  attachWallet,
  createPasskeyOptions,
  createWalletCapabilityOptions,
  createWalletNonce,
  disableWalletCapability,
  enableWalletCapability,
  listPasskeys,
  listWallets,
  openPasskeyWallet,
  removePasskey,
  removeWallet,
  shareWallet,
} from "./credentials";
import type { Operation } from "./operations";

// Ends the sessions that `which` matches, with the tokens they issued.
async function endSessions(
  db: TriadDatabase,
  userId: string,
  which: (sessionId: AnyColumn) => SQL | undefined,
) {
  await db.batch([
    db
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, userId), which(oauthAccessToken.sessionId))),
    db
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), which(oauthRefreshToken.sessionId))),
    db.delete(session).where(and(eq(session.userId, userId), which(session.id))),
  ]);
}

async function listApps({ db, env }: AccountContext, userId: string) {
  const grants = await db
    .select({
      id: oauthClient.clientId,
      name: oauthClient.name,
      scopes: oauthConsent.scopes,
      approvedAt: oauthConsent.updatedAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(oauthConsent.updatedAt);
  const apps = new Map<string, { id: string; name: string; scopes: string[]; approvedAt: Date }>();
  for (const { id, name, approvedAt, ...grant } of grants) {
    const existing = apps.get(id)?.scopes ?? [];
    const granted = scopes.parse(JSON.parse(grant.scopes));
    apps.set(id, {
      id,
      name: name ?? id,
      scopes: [...new Set([...existing, ...granted])],
      approvedAt,
    });
  }

  return Response.json({
    apps: await Promise.all(
      [...apps.values()].map(async (app) => ({
        ...app,
        pairwiseSub: await pairwiseSubject(env.IDENTIFIER_SECRET, userId, app.id),
      })),
    ),
  });
}

async function revokeApp(db: TriadDatabase, userId: string, id: string) {
  const owned = (
    table:
      | typeof oauthConsent
      | typeof oauthAccessToken
      | typeof oauthRefreshToken
      | typeof walletDisclosure
      | typeof walletRequest,
  ) => and(eq(table.userId, userId), eq(table.clientId, id));
  await db.batch([
    db.delete(oauthConsent).where(owned(oauthConsent)),
    db.delete(oauthAccessToken).where(owned(oauthAccessToken)),
    db.delete(oauthRefreshToken).where(owned(oauthRefreshToken)),
    db.delete(walletDisclosure).where(owned(walletDisclosure)),
    db.delete(walletRequest).where(owned(walletRequest)),
    db
      .delete(deviceCode)
      .where(
        and(
          eq(deviceCode.userId, userId),
          or(eq(deviceCode.clientId, id), eq(deviceCode.oauthClientId, id)),
        ),
      ),
  ]);
}

function deleted() {
  return new Response(null, { status: 204 });
}

export async function execute(
  context: AccountContext,
  operation: Operation,
  parameters: Record<string, string>,
  body: unknown,
): Promise<Response> {
  const { db } = context;
  const { userId, sid } = context.principal;
  switch (operation.name) {
    case "listSessions": {
      const rows = await db
        .select({
          id: session.id,
          createdAt: session.createdAt,
          expiresAt: session.expiresAt,
          device: session.userAgent,
        })
        .from(session)
        .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())));
      return Response.json({ sessions: rows.map((row) => ({ ...row, current: row.id === sid })) });
    }
    case "revokeSession": {
      await endSessions(db, userId, (sessionId) => eq(sessionId, parameters.id));
      return deleted();
    }
    case "revokeOtherSessions": {
      await endSessions(db, userId, (sessionId) => (sid ? ne(sessionId, sid) : undefined));
      return deleted();
    }
    case "listApps": {
      return listApps(context, userId);
    }
    case "revokeApp": {
      await revokeApp(db, userId, parameters.id);
      return deleted();
    }
    case "deleteAccount": {
      await db.batch([
        db.delete(deviceCode).where(eq(deviceCode.userId, userId)),
        db
          .delete(keyEvent)
          .where(
            inArray(
              keyEvent.accountId,
              db.select({ id: user.keySourceId }).from(user).where(eq(user.id, userId)),
            ),
          ),
        db.delete(user).where(eq(user.id, userId)),
      ]);
      return deleted();
    }
    case "listPasskeys": {
      return listPasskeys(context);
    }
    case "createPasskeyOptions": {
      return createPasskeyOptions(context, operation.input.parse(body).name);
    }
    case "attachPasskey": {
      return attachPasskey(context, operation.input.parse(body));
    }
    case "removePasskey": {
      return removePasskey(context, parameters.id);
    }
    case "createWalletCapabilityOptions": {
      return createWalletCapabilityOptions(context, parameters.id);
    }
    case "enableWalletCapability": {
      return enableWalletCapability(context, parameters.id, operation.input.parse(body));
    }
    case "disableWalletCapability": {
      return disableWalletCapability(context, parameters.id);
    }
    case "listWallets": {
      return listWallets(context);
    }
    case "openPasskeyWallet": {
      return openPasskeyWallet(context, parameters.id);
    }
    case "createWalletNonce": {
      return createWalletNonce(context);
    }
    case "attachWallet": {
      return attachWallet(context, operation.input.parse(body));
    }
    case "removeWallet": {
      return removeWallet(context, parameters.id);
    }
    case "shareWallet": {
      return shareWallet(context, parameters.app, operation.input.parse(body).address);
    }
    default: {
      const unknownOperation: never = operation;
      throw new Error(`Unknown account operation ${JSON.stringify(unknownOperation)}`);
    }
  }
}
