import { makeSignature } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";

import { AUTH_BASE_PATH } from "../better-auth/auth";
import type { TriadDatabase } from "../better-auth/database";
import { session } from "../better-auth/drizzle-schema";
import type { TriadEnv } from "../better-auth/env";
import { insufficientUserAuthentication, type Principal } from "./authorize";

const PASSKEY_CHALLENGE_COOKIE = "better-auth-passkey";

export interface IssuerAuth {
  handler(request: Request): Response | Promise<Response>;
  $context: Promise<{
    secret: string;
    authCookies: { sessionToken: { name: string } };
    createAuthCookie(name: string): { name: string };
  }>;
}

interface IssuerCall {
  method?: "GET" | "POST";
  body?: unknown;
  cookies?: string[];
}

export type Issuer = ReturnType<typeof createIssuer>;

// Runs the issuer's own Better Auth endpoints, with their hooks and rate limits,
// as the session the access token was issued for.
export function createIssuer(
  auth: IssuerAuth,
  env: TriadEnv,
  db: TriadDatabase,
  request: Request,
  principal: Principal,
) {
  const origin = new URL(env.AUTH_ORIGIN).origin;

  async function sessionCookie(): Promise<string | undefined> {
    if (!principal.sid) {
      return undefined;
    }

    const row = await db
      .select({ token: session.token })
      .from(session)
      .where(and(eq(session.id, principal.sid), eq(session.userId, principal.userId)))
      .get();
    if (!row) {
      return undefined;
    }

    const context = await auth.$context;
    const signed = `${row.token}.${await makeSignature(row.token, context.secret)}`;

    return `${context.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`;
  }

  async function call(path: string, { method = "POST", body, cookies = [] }: IssuerCall = {}) {
    const headers = new Headers({ origin, "content-type": "application/json" });
    const clientAddress = request.headers.get("cf-connecting-ip");
    if (clientAddress) {
      headers.set("cf-connecting-ip", clientAddress);
    }
    if (cookies.length) {
      headers.set("cookie", cookies.join("; "));
    }

    return auth.handler(
      new Request(`${origin}${AUTH_BASE_PATH}${path}`, {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      }),
    );
  }

  async function callAsSession(path: string, init: IssuerCall = {}) {
    const cookie = await sessionCookie();
    if (!cookie) {
      return insufficientUserAuthentication(principal.resource);
    }

    return call(path, { ...init, cookies: [cookie, ...(init.cookies ?? [])] });
  }

  async function passkeyChallengeCookie(): Promise<string> {
    const context = await auth.$context;

    return context.createAuthCookie(PASSKEY_CHALLENGE_COOKIE).name;
  }

  return { call, callAsSession, passkeyChallengeCookie };
}

// Passes an issuer refusal through without its cookies.
export function relay(response: Response): Response {
  const headers = new Headers();
  for (const name of ["content-type", "www-authenticate"]) {
    const value = response.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  return new Response(response.body, { status: response.status, headers });
}
