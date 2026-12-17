import type {
  OAuthOptions,
  OAuthProviderExtension,
  OAuthResourceInput,
  ResourceServerMetadata,
  Scope,
} from "@better-auth/oauth-provider";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { ACCOUNT_SCOPES } from "identity/account-scopes";

import { base, isAccountsOnlyScope, mcpPath } from "../../account/operations";
import { isRecord } from "../../utils";
import { AUTH_BASE_PATH, accountsOrigin } from "../auth";
import { DISCLOSURE_SCOPES, canonicalDisclosureScopes } from "../disclosures";

export const ACCESS_TOKEN_TTL_SECONDS = 5 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

const RESOURCE_SCOPES = [...DISCLOSURE_SCOPES, ...ACCOUNT_SCOPES] as const;
// MCP clients ask for scopes_supported first and step up to the rest when a tool needs it.
const MCP_STARTING_SCOPES = ACCOUNT_SCOPES.filter((scope) => scope.endsWith(":read"));

export type TriadScope = (typeof RESOURCE_SCOPES)[number];

export interface TriadResourceRequest {
  resource?: string | readonly string[];
  scopes: readonly string[];
}

export type TriadResourceErrorCode = "invalid_scope" | "invalid_target";

export class TriadResourceRequestError extends Error {
  readonly code: TriadResourceErrorCode;

  constructor(code: TriadResourceErrorCode, message: string) {
    super(message);
    this.name = "TriadResourceRequestError";
    this.code = code;
  }
}

export interface ResolvedTriadResourceRequest {
  audience: string | [string, string];
  issueRefreshToken: boolean;
  resource: string;
  resources: [string];
  scopes: TriadScope[];
}

export interface TriadProtectedResourceMetadata {
  metadataUrl: string;
  document: ResourceServerMetadata;
}

export type TriadResourceOAuthProviderOptions = Pick<
  OAuthOptions<Scope[]>,
  | "accessTokenExpiresIn"
  | "enforcePerClientResources"
  | "refreshTokenExpiresIn"
  | "resources"
  | "resourceSeedMode"
  | "scopes"
>;

export interface TriadRecognizedResource extends OAuthResourceInput {
  name: string;
  accessTokenTtl: number;
  allowedScopes: TriadScope[];
  disabled: false;
}

export interface TriadResourceFragment {
  oauthProviderOptions: TriadResourceOAuthProviderOptions;
  oauthProviderExtensions: OAuthProviderExtension[];
  betterAuthPlugins: BetterAuthPlugin[];
  protectedResourceMetadata: TriadProtectedResourceMetadata[];
  recognizedResources: TriadRecognizedResource[];
  authorizationServer: string;
}

function refuseAccountsOnlyScopes(
  accountsClientId: string,
  clientId: unknown,
  scopes: readonly string[],
): void {
  if (clientId === accountsClientId) {
    return;
  }

  const reserved = scopes.find(isAccountsOnlyScope);
  if (reserved) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid_scope",
      error_description: `${reserved} is reserved for Triad Accounts`,
    });
  }
}

function requestedScopes(scope: unknown): string[] {
  return typeof scope === "string" ? scope.split(" ").filter(Boolean) : [];
}

// Authorization refuses the scopes up front; token issuance covers every other grant.
function accountsOnlyScopeExtension(accountsClientId: string): OAuthProviderExtension {
  return {
    name: "accounts-only-scopes",
    beforeAuthorization: ({ client, query }) =>
      refuseAccountsOnlyScopes(accountsClientId, client.clientId, requestedScopes(query.scope)),
    beforeTokenIssuance: ({ client, scopes }) =>
      refuseAccountsOnlyScopes(accountsClientId, client.clientId, scopes),
  };
}

function accountsOnlyDeviceScopes(accountsClientId: string): BetterAuthPlugin {
  return {
    id: "accounts-only-device-scopes",
    hooks: {
      before: [
        {
          matcher: (context) => context.path === "/device/code",
          handler: createAuthMiddleware(async (ctx) => {
            const body = isRecord(ctx.body) ? ctx.body : {};
            refuseAccountsOnlyScopes(accountsClientId, body.client_id, requestedScopes(body.scope));
          }),
        },
      ],
    },
  };
}

function canonicalOrigin(authOrigin: string): string {
  return new URL(authOrigin).origin;
}

function authorizationServer(origin: string): string {
  return new URL(AUTH_BASE_PATH, origin).href;
}

function accountResource(origin: string): TriadRecognizedResource {
  return {
    identifier: new URL(base, origin).href,
    name: "Triad Accounts",
    accessTokenTtl: ACCESS_TOKEN_TTL_SECONDS,
    allowedScopes: [...RESOURCE_SCOPES],
    disabled: false,
  };
}

// The MCP server is its own protected resource: RFC 9728 requires the metadata
// behind a 401 to name the exact URL the client called.
function mcpResource(origin: string): TriadRecognizedResource {
  return {
    identifier: new URL(mcpPath, origin).href,
    name: "Triad Accounts MCP",
    accessTokenTtl: ACCESS_TOKEN_TTL_SECONDS,
    allowedScopes: [...ACCOUNT_SCOPES],
    disabled: false,
  };
}

function metadataUrl(identifier: string): string | undefined {
  const resource = new URL(identifier);
  if (resource.protocol !== "https:") {
    return undefined;
  }

  resource.pathname = `/.well-known/oauth-protected-resource${
    resource.pathname === "/" ? "" : resource.pathname
  }`;
  resource.search = "";

  return resource.href;
}

function protectedResourceMetadata(
  resource: TriadRecognizedResource,
  issuer: string,
  scopesSupported: readonly TriadScope[],
): TriadProtectedResourceMetadata | undefined {
  const location = metadataUrl(resource.identifier);
  if (!location) {
    return undefined;
  }

  return {
    metadataUrl: location,
    document: {
      resource: resource.identifier,
      authorization_servers: [issuer],
      scopes_supported: [...scopesSupported],
      bearer_methods_supported: ["header"],
      resource_name: resource.name,
    },
  };
}

export function createTriadResourceFragment(env: { AUTH_ORIGIN: string }): TriadResourceFragment {
  const origin = canonicalOrigin(env.AUTH_ORIGIN);
  const issuer = authorizationServer(origin);
  const account = accountResource(origin);
  const mcp = mcpResource(origin);
  const recognizedResources = [account, mcp];
  const scopes: TriadScope[] = [...RESOURCE_SCOPES];
  const accountsClientId = `${accountsOrigin(origin)}/client.json`;

  return {
    authorizationServer: issuer,
    recognizedResources,
    oauthProviderOptions: {
      scopes,
      resources: recognizedResources,
      resourceSeedMode: "overwrite",
      enforcePerClientResources: false,
      accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
    },
    oauthProviderExtensions: [accountsOnlyScopeExtension(accountsClientId)],
    betterAuthPlugins: [accountsOnlyDeviceScopes(accountsClientId)],
    protectedResourceMetadata: [
      protectedResourceMetadata(account, issuer, account.allowedScopes),
      protectedResourceMetadata(mcp, issuer, MCP_STARTING_SCOPES),
    ].flatMap((metadata) => (metadata ? [metadata] : [])),
  };
}

function exactRequestedResource(resource: TriadResourceRequest["resource"]): string {
  if (typeof resource === "string" && resource.length > 0) {
    return resource;
  }
  if (Array.isArray(resource) && resource.length === 1 && resource[0]) {
    return resource[0];
  }

  throw new TriadResourceRequestError(
    "invalid_target",
    "exactly one recognized resource is required",
  );
}

function canonicalScopes(
  resource: TriadRecognizedResource,
  requested: readonly string[],
): TriadScope[] {
  const uniqueRequested = new Set(requested);
  if (uniqueRequested.size !== requested.length) {
    throw new TriadResourceRequestError("invalid_scope", "duplicate scopes are not allowed");
  }

  if (requested.some((scope) => !resource.allowedScopes.some((allowed) => allowed === scope))) {
    throw new TriadResourceRequestError("invalid_scope", "unsupported resource scope");
  }
  const permissions = ACCOUNT_SCOPES.filter((scope) => uniqueRequested.has(scope));
  const disclosures = requested.filter((scope) => !permissions.some((item) => item === scope));
  if (!disclosures.length && permissions.length) {
    return permissions;
  }
  try {
    return [...canonicalDisclosureScopes(disclosures), ...permissions];
  } catch (error) {
    throw new TriadResourceRequestError(
      "invalid_scope",
      error instanceof Error ? error.message : "invalid scopes",
    );
  }
}

export function resolveTriadResourceRequest(
  fragment: TriadResourceFragment,
  request: TriadResourceRequest,
): ResolvedTriadResourceRequest {
  const identifier = exactRequestedResource(request.resource);
  const resource = fragment.recognizedResources.find(
    (candidate) => candidate.identifier === identifier,
  );
  if (!resource) {
    throw new TriadResourceRequestError(
      "invalid_target",
      `resource ${identifier} is not recognized`,
    );
  }

  const scopes = canonicalScopes(resource, request.scopes);
  const audience = scopes.includes("openid")
    ? ([resource.identifier, `${fragment.authorizationServer}/oauth2/userinfo`] satisfies [
        string,
        string,
      ])
    : resource.identifier;

  return {
    resource: resource.identifier,
    resources: [resource.identifier],
    scopes,
    audience,
    issueRefreshToken: false,
  };
}
