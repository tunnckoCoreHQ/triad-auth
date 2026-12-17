import { eq } from "drizzle-orm";
import { z } from "zod";

import type { TriadDatabase } from "../better-auth/database";
import { oauthClient, oauthConsent, user } from "../better-auth/drizzle-schema";
import type { TriadEnv } from "../better-auth/env";
import { accountSubjectWebAuthnUserId } from "../better-auth/identity/passkey-username";
import { disclosedWallet, walletAccounts } from "../better-auth/identity/siwx";
import { canAttachCredentials, isWalletProvider } from "../better-auth/identity/subjects";
import {
  completeWalletCapabilityRequest,
  createPasskeyWalletOptions,
  createWalletCapabilityRequest,
  disableWalletCapability as disablePasskeyWallet,
  listAccountPasskeys,
} from "../better-auth/wallet";
import { type Principal, scopes } from "./authorize";
import { type Issuer, relay } from "./issuer";

export interface AccountContext {
  db: TriadDatabase;
  env: TriadEnv;
  principal: Principal;
  issuer: Issuer;
}

const registrationOptions = z.looseObject({ user: z.looseObject({}) });

function done(response: Response, status: 201 | 204): Response {
  return response.ok ? new Response(null, { status }) : relay(response);
}

function cookieValue(response: Response, name: string): string | undefined {
  const pair = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0] ?? "")
    .find((candidate) => candidate.startsWith(`${name}=`));

  return pair?.slice(name.length + 1);
}

export async function listPasskeys({ env, principal }: AccountContext) {
  return Response.json(await listAccountPasskeys(env, principal.userId));
}

// The challenge cookie of the passkey ceremony travels to Accounts as opaque state.
export async function createPasskeyOptions({ issuer, principal }: AccountContext, name: string) {
  const response = await issuer.callAsSession(
    `/passkey/generate-register-options?${new URLSearchParams({ name })}`,
    { method: "GET" },
  );
  if (!response.ok) {
    return relay(response);
  }

  const state = cookieValue(response, await issuer.passkeyChallengeCookie());
  if (!state) {
    throw new Error("Passkey registration did not set its challenge");
  }
  const options = registrationOptions.parse(await response.json());

  return Response.json({
    options: {
      ...options,
      user: { ...options.user, id: accountSubjectWebAuthnUserId(principal.userId) },
    },
    state,
  });
}

export async function attachPasskey(
  { issuer }: AccountContext,
  { name, response, state }: { name: string; response: unknown; state: string },
) {
  const challenge = await issuer.passkeyChallengeCookie();
  const verified = await issuer.callAsSession("/passkey/verify-registration", {
    body: { response, name },
    cookies: [`${challenge}=${state}`],
  });

  return done(verified, 201);
}

export async function removePasskey({ issuer }: AccountContext, id: string) {
  return done(await issuer.callAsSession("/passkey/delete-passkey", { body: { id } }), 204);
}

export async function createWalletCapabilityOptions(
  { env, principal }: AccountContext,
  id: string,
) {
  return Response.json(await createWalletCapabilityRequest(env, principal.userId, id));
}

export async function enableWalletCapability(
  { env, principal }: AccountContext,
  id: string,
  body: Record<string, unknown>,
) {
  await completeWalletCapabilityRequest(env, principal.userId, id, body);

  return new Response(null, { status: 204 });
}

export async function disableWalletCapability({ env, principal }: AccountContext, id: string) {
  await disablePasskeyWallet(env, principal.userId, id);

  return new Response(null, { status: 204 });
}

async function sharedWallets(db: TriadDatabase, userId: string) {
  const grants = await db
    .select({ app: oauthClient.clientId, name: oauthClient.name, scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId));
  const apps = new Map<string, string>();
  for (const grant of grants) {
    if (scopes.parse(JSON.parse(grant.scopes)).includes("wallet")) {
      apps.set(grant.app, grant.name ?? grant.app);
    }
  }

  return Promise.all(
    [...apps].map(async ([app, name]) => ({
      app,
      name,
      address: (await disclosedWallet(db, userId, app)) ?? null,
    })),
  );
}

export async function listWallets({ db, principal }: AccountContext) {
  const [owner, wallets, shared] = await Promise.all([
    db.select({ provider: user.provider }).from(user).where(eq(user.id, principal.userId)).get(),
    walletAccounts(db, principal.userId),
    sharedWallets(db, principal.userId),
  ]);
  // A wallet Identity Source is the account itself, so its wallet stays.
  const removable = !isWalletProvider(owner?.provider);

  return Response.json({
    wallets: wallets.map((wallet) => ({ ...wallet, removable })),
    attachable: canAttachCredentials(owner?.provider),
    shared,
  });
}

export async function openPasskeyWallet({ env, principal }: AccountContext, id: string) {
  return Response.json(await createPasskeyWalletOptions(env, principal.userId, id));
}

export async function createWalletNonce({ issuer }: AccountContext) {
  const response = await issuer.call("/siwx/nonce");
  if (!response.ok) {
    return relay(response);
  }

  return Response.json(await response.json());
}

export async function attachWallet(
  { issuer }: AccountContext,
  body: { message: string; signature: string },
) {
  return done(await issuer.callAsSession("/siwx/link", { body }), 201);
}

export async function removeWallet({ issuer }: AccountContext, id: string) {
  return done(await issuer.callAsSession("/unlink-account", { body: { accountId: id } }), 204);
}

export async function shareWallet({ issuer }: AccountContext, app: string, address: string) {
  const response = await issuer.callAsSession("/siwx/wallet-disclosure", {
    body: { client_id: app, address },
  });

  return done(response, 204);
}
