import { handleAccountRequest } from "./account";
import type { IssuerAuth } from "./account/issuer";
import { base as accountPath } from "./account/operations";
import { AUTH_BASE_PATH, accountsOrigin, createTriadAuth } from "./better-auth/auth";
import { createTriadConfiguration } from "./better-auth/configuration";
import type { TriadEnv } from "./better-auth/env";
import { createTriadResourceFragment } from "./better-auth/resources";
import { handleWalletBrokerRequest } from "./better-auth/wallet";

interface TriadAuthService extends IssuerAuth {
  api: {
    getSession(input: { headers: Headers }): Promise<{ user: { id: string } } | null>;
    signJWT(input: { body: { payload: Record<string, unknown> } }): Promise<{ token: string }>;
  };
}

interface WorkerServices<Configuration> {
  createTriadConfiguration(env: TriadEnv): Configuration;
  createTriadAuth(env: TriadEnv, configuration: Configuration): TriadAuthService;
  handleWalletBroker(request: Request, env: TriadEnv, auth: TriadAuthService): Promise<Response>;
  fetchAssets(request: Request, env: TriadEnv): Promise<Response>;
}

const WALLET_API_BASE_PATH = "/api/wallet";
const ACCOUNTS_CORS_PATHS = new Set([
  `${AUTH_BASE_PATH}/.well-known/openid-configuration`,
  `${AUTH_BASE_PATH}/.well-known/oauth-authorization-server`,
  `${AUTH_BASE_PATH}/oauth2/token`,
  `${AUTH_BASE_PATH}/oauth2/userinfo`,
  `${AUTH_BASE_PATH}/oauth2/revoke`,
  `${AUTH_BASE_PATH}/jwks`,
  `/.well-known/oauth-protected-resource${accountPath}`,
]);
const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self'",
  ].join("; "),
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
};

export function isAuthPath(pathname: string): boolean {
  return pathname === AUTH_BASE_PATH || pathname.startsWith(`${AUTH_BASE_PATH}/`);
}

function crossOriginOpenerPolicy(pathname: string): "same-origin" | "unsafe-none" {
  if (isAuthPath(pathname) || pathname === "/consent" || pathname === "/consent/") {
    return "unsafe-none";
  }

  return "same-origin";
}

function protectedResourceDocument(url: URL, env: TriadEnv) {
  if (!url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
    return undefined;
  }

  const fragment = createTriadResourceFragment(env);

  return fragment.protectedResourceMetadata.find(({ metadataUrl }) => metadataUrl === url.href)
    ?.document;
}

function withSecurityHeaders(response: Response, env: TriadEnv, pathname: string): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    secured.headers.set(name, value);
  }
  secured.headers.set("cross-origin-opener-policy", crossOriginOpenerPolicy(pathname));

  try {
    if (new URL(env.AUTH_ORIGIN).protocol === "https:") {
      secured.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    }
  } catch {
    // Authentication configuration validates AUTH_ORIGIN on authenticated routes.
  }

  return secured;
}

export function createWorker<Configuration>(services: WorkerServices<Configuration>) {
  let auth: TriadAuthService | undefined;
  const getAuth = (env: TriadEnv) =>
    (auth ??= services.createTriadAuth(env, services.createTriadConfiguration(env)));

  return {
    async fetch(request, env, _context) {
      const url = new URL(request.url);
      const account = url.pathname === accountPath || url.pathname.startsWith(`${accountPath}/`);
      const cors = account || ACCOUNTS_CORS_PATHS.has(url.pathname);
      const origin = request.headers.get("origin");
      const respond = (response: Response) => {
        const secured = withSecurityHeaders(response, env, url.pathname);
        if (cors) {
          secured.headers.append("vary", "Origin");
          if (origin && origin === accountsOrigin(env.AUTH_ORIGIN)) {
            secured.headers.set("access-control-allow-origin", origin);
            secured.headers.set("access-control-expose-headers", "WWW-Authenticate");
            secured.headers.set("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
            secured.headers.set("access-control-allow-headers", "Authorization, Content-Type");
          }
        }
        return secured;
      };
      if (cors && request.method === "OPTIONS") {
        return respond(new Response(null, { status: 204 }));
      }
      if (account) {
        return respond(await handleAccountRequest(request, env, getAuth(env)));
      }
      const resourceDocument = protectedResourceDocument(url, env);
      if (resourceDocument) {
        return respond(Response.json(resourceDocument));
      }

      if (
        url.pathname === WALLET_API_BASE_PATH ||
        url.pathname.startsWith(`${WALLET_API_BASE_PATH}/`)
      ) {
        return withSecurityHeaders(
          await services.handleWalletBroker(request, env, getAuth(env)),
          env,
          url.pathname,
        );
      }

      if (isAuthPath(url.pathname)) {
        const authResponse = await getAuth(env).handler(request);

        return respond(authResponse);
      }

      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return respond(Response.json({ error: "not_found" }, { status: 404 }));
      }
      return withSecurityHeaders(await services.fetchAssets(request, env), env, url.pathname);
    },
  } satisfies ExportedHandler<TriadEnv>;
}

export default createWorker({
  createTriadConfiguration,
  createTriadAuth,
  handleWalletBroker: handleWalletBrokerRequest,
  fetchAssets(request, env) {
    return env.ASSETS.fetch(request);
  },
});
