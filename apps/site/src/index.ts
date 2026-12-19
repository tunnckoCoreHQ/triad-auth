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
const PROTECTED_RESOURCE_PATH = "/.well-known/oauth-protected-resource";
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

// RFC 8414 puts the well-known segment before the path of the issuer.
const ISSUER_METADATA_PATHS = new Map(
  ["oauth-authorization-server", "openid-configuration"].map((name) => [
    `/.well-known/${name}${AUTH_BASE_PATH}`,
    `${AUTH_BASE_PATH}/.well-known/${name}`,
  ]),
);

export function isAuthPath(pathname: string): boolean {
  return pathname === AUTH_BASE_PATH || pathname.startsWith(`${AUTH_BASE_PATH}/`);
}

function crossOriginOpenerPolicy(pathname: string): "same-origin" | "unsafe-none" {
  if (isAuthPath(pathname)) {
    return "unsafe-none";
  }

  return "same-origin";
}

function protectedResourceDocument(url: URL, env: TriadEnv) {
  if (!url.pathname.startsWith(PROTECTED_RESOURCE_PATH)) {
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
  // On Workers, a promise dies with the request that created it. Requests share an instance only
  // after it has started, or one that ended early would leave the others waiting forever.
  async function getAuth(env: TriadEnv): Promise<TriadAuthService> {
    if (auth) {
      return auth;
    }

    const created = services.createTriadAuth(env, services.createTriadConfiguration(env));
    await created.$context;
    auth ??= created;

    return auth;
  }

  return {
    async fetch(request, env, _context) {
      const url = new URL(request.url);
      const metadataPath = ISSUER_METADATA_PATHS.get(url.pathname);
      const within = (base: string) => url.pathname === base || url.pathname.startsWith(`${base}/`);
      if (!within("/api") && !within(PROTECTED_RESOURCE_PATH) && !metadataPath) {
        return withSecurityHeaders(await services.fetchAssets(request, env), env, url.pathname);
      }

      // Accounts runs every interactive screen and calls the issuer with its cookies.
      const origin = request.headers.get("origin");
      const respond = (response: Response) => {
        const secured = withSecurityHeaders(response, env, url.pathname);
        secured.headers.append("vary", "Origin");
        if (origin && origin === accountsOrigin(env.AUTH_ORIGIN)) {
          secured.headers.set("access-control-allow-origin", origin);
          secured.headers.set("access-control-allow-credentials", "true");
          secured.headers.set("access-control-expose-headers", "WWW-Authenticate");
          secured.headers.set("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
          secured.headers.set("access-control-allow-headers", "Authorization, Content-Type");
        }
        return secured;
      };
      if (request.method === "OPTIONS") {
        // Browsers ask before each call from Accounts. Two hours is the longest Chrome remembers.
        return respond(
          new Response(null, { status: 204, headers: { "access-control-max-age": "7200" } }),
        );
      }
      if (within(accountPath)) {
        return respond(await handleAccountRequest(request, env, await getAuth(env)));
      }
      if (within(WALLET_API_BASE_PATH)) {
        return respond(await services.handleWalletBroker(request, env, await getAuth(env)));
      }
      if (metadataPath || isAuthPath(url.pathname)) {
        const { handler } = await getAuth(env);

        return respond(
          await handler(metadataPath ? new Request(new URL(metadataPath, url), request) : request),
        );
      }
      const resourceDocument = protectedResourceDocument(url, env);

      return respond(
        resourceDocument
          ? Response.json(resourceDocument)
          : Response.json({ error: "not_found" }, { status: 404 }),
      );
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
