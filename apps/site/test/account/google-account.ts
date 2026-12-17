import { makeSignature } from "better-auth/crypto";

import { createTriadAuth } from "../../src/better-auth/auth";
import { createTriadConfiguration } from "../../src/better-auth/configuration";
import type { TriadEnv } from "../../src/better-auth/env";

// A Google account signed in on the issuer, as the social callback leaves it.
export async function googleAccount(env: TriadEnv) {
  const context = await createTriadAuth(env, createTriadConfiguration(env)).$context;
  const accountSub = `acc_${"a".repeat(64)}`;
  await context.internalAdapter.createUser(
    {
      name: accountSub,
      email: `${accountSub}@identity.invalid`,
      emailVerified: false,
      provider: "google",
      providerSub: `pid_google_${"a".repeat(64)}`,
    },
    { method: "google" },
  );
  const { token } = await context.internalAdapter.createSession(accountSub);
  const signed = `${token}.${await makeSignature(token, context.secret)}`;

  return {
    accountSub,
    cookie: `${context.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`,
  };
}
