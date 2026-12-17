import { and, eq, gt } from "drizzle-orm";
import { importJWK, jwtVerify } from "jose";
import { z } from "zod";

import { AUTH_BASE_PATH } from "../better-auth/auth";
import type { TriadDatabase } from "../better-auth/database";
import { jwks, oauthClient, oauthConsent, session } from "../better-auth/drizzle-schema";
import { base, type Operation } from "./operations";

export const scopes = z.array(z.string());
const claims = z.object({
  account_sub: z.string().min(1),
  client_id: z.string().min(1),
  scope: z.string(),
  sid: z.string().min(1).optional(),
  triad_auth_time: z.number().int().optional(),
  cnf: z.never().optional(),
});

export interface Principal {
  userId: string;
  sid?: string;
  scopes: string[];
  authTime?: number;
}

async function verify(token: string, origin: string, db: TriadDatabase) {
  const { payload } = await jwtVerify(
    token,
    async ({ kid }) => {
      if (!kid) {
        throw new Error("Missing signing key");
      }
      const key = await db
        .select({ publicKey: jwks.publicKey })
        .from(jwks)
        .where(eq(jwks.id, kid))
        .get();
      if (!key) {
        throw new Error("Unknown signing key");
      }
      return importJWK(JSON.parse(key.publicKey), "ES256");
    },
    {
      issuer: new URL(AUTH_BASE_PATH, origin).href,
      audience: new URL(base, origin).href,
      algorithms: ["ES256"],
      typ: "at+jwt",
      requiredClaims: ["exp", "iat", "sub", "jti"],
    },
  );
  return claims.parse(payload);
}

export async function authenticate(request: Request, origin: string, db: TriadDatabase) {
  const token = /^Bearer ([^ ]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const payload = token ? await verify(token, origin, db).catch(() => undefined) : undefined;
  const invalid = () =>
    Response.json(
      { error: "invalid_token" },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource${base}"`,
        },
      },
    );
  if (!payload) {
    return invalid();
  }
  const { account_sub: userId, client_id: clientId, sid } = payload;
  if (sid) {
    const active = await db
      .select({ id: session.id })
      .from(session)
      .where(
        and(eq(session.id, sid), eq(session.userId, userId), gt(session.expiresAt, new Date())),
      )
      .get();
    if (!active) {
      return invalid();
    }
  }
  const grants = await db
    .select({ scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(
      and(
        eq(oauthConsent.userId, userId),
        eq(oauthConsent.clientId, clientId),
        eq(oauthClient.disabled, false),
      ),
    );
  if (!grants.length) {
    return invalid();
  }
  const granted = new Set(grants.flatMap((grant) => scopes.parse(JSON.parse(grant.scopes))));
  return {
    userId,
    sid,
    scopes: payload.scope.split(" ").filter((scope) => granted.has(scope)),
    authTime: payload.triad_auth_time,
  } satisfies Principal;
}

export function permit(principal: Principal, operation: Operation) {
  if (!principal.scopes.includes(operation.scope)) {
    return Response.json(
      { error: "insufficient_scope" },
      {
        status: 403,
        headers: {
          "WWW-Authenticate": `Bearer error="insufficient_scope", scope="${operation.scope}"`,
        },
      },
    );
  }
  if (!("fresh" in operation)) {
    return;
  }
  const now = Math.floor(Date.now() / 1000);
  const { authTime } = principal;
  if (!authTime || authTime > now || now - authTime > 300) {
    return insufficientUserAuthentication();
  }
}

export function insufficientUserAuthentication() {
  return Response.json(
    { error: "insufficient_user_authentication" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Bearer error="insufficient_user_authentication", max_age="300"',
      },
    },
  );
}
