import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { deriveEncryptionKey, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { oAuthProxy } from "better-auth/plugins";

import { isRecord } from "../utils";
import type { TriadEnv } from "./env";
import { isSocialProvider, mapSocialProfile } from "./identity";

const NIGHTLY = "https://nightly.triad-auth.wgw.lol";
const PROXIED_ISSUER = /^https:\/\/(?:pr-[1-9]\d*\.)?nightly\.triad-auth\.wgw\.lol$/;

// Nightly receives every provider callback for itself and for previews. It forwards the
// provider profile to the preview that started sign-in, but maps the identity with nightly's
// secrets and keeps only the basic fields. The preview maps it again with its own secrets.
function remapProxiedIdentity(env: TriadEnv, secret: string) {
  const key = deriveEncryptionKey(secret, "oauth-proxy-profile");

  return {
    id: "triad-oauth-proxy-identity",
    hooks: {
      before: [
        {
          matcher: (context) => context.path === "/callback/:id/oauth-proxy",
          handler: createAuthMiddleware(async (ctx) => {
            const sealed = ctx.query?.profile;
            const opened =
              typeof sealed === "string"
                ? await symmetricDecrypt({ key, data: sealed }).catch(() => undefined)
                : undefined;
            const handoff: unknown = opened ? JSON.parse(opened) : undefined;
            if (
              !isRecord(handoff) ||
              !isRecord(handoff.userInfo) ||
              !isRecord(handoff.account) ||
              !isSocialProvider(handoff.account.providerId)
            ) {
              return;
            }

            const identity = await mapSocialProfile(
              env,
              handoff.account.providerId,
              handoff.profile,
            );
            const profile = await symmetricEncrypt({
              key,
              data: JSON.stringify({ ...handoff, userInfo: { ...handoff.userInfo, ...identity } }),
            });

            return { context: { query: { ...ctx.query, profile } } };
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

export function createOAuthProxy(env: TriadEnv) {
  if (!PROXIED_ISSUER.test(env.AUTH_ORIGIN)) {
    return [];
  }
  const secret = env.OAUTH_PROXY_SECRET;
  if (!secret) {
    throw new Error("OAUTH_PROXY_SECRET is required");
  }

  return [
    oAuthProxy({ currentURL: env.AUTH_ORIGIN, productionURL: NIGHTLY, secret }),
    remapProxiedIdentity(env, secret),
  ];
}
