import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import * as z from "zod";

import {
  type CimdAdmissionDependencies,
  createPublicUrlCheck,
  type Fetcher,
} from "../admission/cimd";
import { DISCLOSURE_SCOPES } from "../disclosures";
import { ACCESS_TOKEN_TTL_SECONDS, metadataUrl } from "./index";

const METADATA_TIMEOUT_MS = 5_000;

const protectedResourceMetadata = z.object({
  resource: z.string(),
  authorization_servers: z.array(z.string()).optional(),
  scopes_supported: z.array(z.string()).optional(),
  resource_name: z.string().optional(),
});

function invalidTarget(description: string): never {
  throw new APIError("BAD_REQUEST", { error: "invalid_target", error_description: description });
}

function metadataLocation(resource: string, issuer: string): string {
  let url: URL;
  try {
    url = new URL(resource);
  } catch {
    invalidTarget("resource must be an absolute URL");
  }
  const location = metadataUrl(resource);
  if (
    !location ||
    url.username ||
    url.password ||
    resource.includes("?") ||
    resource.includes("#")
  ) {
    invalidTarget("resource must be an https URL without credentials, query or fragment");
  }
  if (url.origin === new URL(issuer).origin) {
    invalidTarget("Triad's own resources cannot be registered");
  }

  return location;
}

async function readMetadata(
  location: string,
  isPublicUrl: (value: string) => Promise<boolean>,
  fetcher: Fetcher,
) {
  if (!(await isPublicUrl(location))) {
    invalidTarget(`${location} is not on a public host`);
  }

  const response = await fetcher(location, {
    headers: { accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
  }).catch(() => undefined);
  const body: unknown = response?.ok ? await response.json().catch(() => undefined) : undefined;
  const metadata = protectedResourceMetadata.safeParse(body);
  if (!metadata.success) {
    invalidTarget(`${location} did not return protected resource metadata`);
  }

  return metadata.data;
}

// An MCP server names its authorization servers in its own protected resource metadata
// (RFC 9728), so that document, not the caller, decides whether Triad may issue tokens for it.
export function createResourceRegistration(
  issuer: string,
  dependencies: CimdAdmissionDependencies = {},
) {
  const fetcher = dependencies.fetch ?? globalThis.fetch;
  const isPublicUrl = createPublicUrlCheck(dependencies);

  return {
    id: "triad-resource-registration",
    endpoints: {
      registerOAuthResource: createAuthEndpoint(
        "/oauth2/resources",
        {
          method: "POST",
          body: z.object({ resource: z.string().min(1) }).strict(),
          metadata: { noStore: true },
        },
        async (ctx) => {
          const { resource } = ctx.body;
          const location = metadataLocation(resource, issuer);

          const metadata = await readMetadata(location, isPublicUrl, fetcher);
          if (metadata.resource !== resource) {
            invalidTarget(`${location} names the resource ${metadata.resource}`);
          }
          if (!metadata.authorization_servers?.includes(issuer)) {
            invalidTarget(`${location} does not name ${issuer} in authorization_servers`);
          }
          const unsupported = metadata.scopes_supported?.filter(
            (scope) => !DISCLOSURE_SCOPES.some((supported) => supported === scope),
          );
          if (unsupported?.length) {
            throw new APIError("BAD_REQUEST", {
              error: "invalid_scope",
              error_description: `Triad cannot grant ${unsupported.join(" ")} for this resource`,
            });
          }

          const now = new Date();
          const policy = {
            name: metadata.resource_name?.trim() || resource,
            accessTokenTtl: ACCESS_TOKEN_TTL_SECONDS,
            allowedScopes: [...DISCLOSURE_SCOPES],
            disabled: false,
            updatedAt: now,
          };
          const where = [{ field: "identifier", value: resource }];
          const existing = await ctx.context.adapter.findOne({ model: "oauthResource", where });
          if (existing) {
            await ctx.context.adapter.update({ model: "oauthResource", where, update: policy });
          } else {
            await ctx.context.adapter.create({
              model: "oauthResource",
              data: {
                ...policy,
                identifier: resource,
                refreshTokenTtl: null,
                accessTokenFormat: null,
                signingAlgorithm: null,
                signingKeyId: null,
                customClaims: null,
                dpopBoundAccessTokensRequired: false,
                policyVersion: 1,
                metadata: null,
                createdAt: now,
              },
            });
          }

          return ctx.json({
            resource,
            resource_name: policy.name,
            authorization_servers: [issuer],
            scopes_supported: policy.allowedScopes,
          });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
