import { openAPI } from "better-auth/plugins";
import { z } from "zod";

import { AUTH_BASE_PATH, createTriadAuth } from "../better-auth/auth";
import { createTriadConfiguration } from "../better-auth/configuration";
import type { TriadEnv } from "../better-auth/env";
import { base, type Operation, operations, pathParameters } from "./operations";
import { accountPermissions } from "./permissions";

const STATUS_DESCRIPTIONS = { 200: "OK", 201: "Created", 204: "No Content" } as const;

function json(schema: z.ZodType) {
  return { "application/json": { schema: z.toJSONSchema(schema) } };
}

function describe(operation: Operation) {
  return {
    operationId: operation.name,
    summary: operation.summary,
    security: [{ accountOAuth: [operation.scope] }],
    parameters: pathParameters(operation).map((name) => ({
      name,
      in: "path",
      required: true,
      schema: { type: "string", minLength: 1 },
    })),
    ...("input" in operation
      ? { requestBody: { required: true, content: json(operation.input) } }
      : {}),
    responses: {
      [operation.status]: {
        description: STATUS_DESCRIPTIONS[operation.status],
        ...("output" in operation ? { content: json(operation.output) } : {}),
      },
      400: { description: "Invalid request" },
      401: { description: "Invalid token or fresh sign-in required" },
      403: { description: "Insufficient scope" },
    },
  };
}

export async function openApiDocument(env: TriadEnv) {
  const configuration = createTriadConfiguration(env);
  const auth = createTriadAuth(env, {
    ...configuration,
    plugins: [...configuration.plugins, openAPI({ disableDefaultReference: true })] as const,
  });
  const schema = await auth.api.generateOpenAPISchema();
  const issuer = new URL(AUTH_BASE_PATH, env.AUTH_ORIGIN).href;
  const paths: Record<string, object> = Object.fromEntries(
    Object.entries(schema.paths).map(([path, item]) => [AUTH_BASE_PATH + path, item]),
  );
  for (const operation of operations) {
    const path = base + operation.path;
    paths[path] = { ...paths[path], [operation.method.toLowerCase()]: describe(operation) };
  }

  return Response.json({
    ...schema,
    paths,
    servers: [{ url: new URL(env.AUTH_ORIGIN).origin }],
    components: {
      ...schema.components,
      securitySchemes: {
        ...schema.components.securitySchemes,
        accountOAuth: {
          type: "oauth2",
          flows: {
            authorizationCode: {
              authorizationUrl: `${issuer}/oauth2/authorize`,
              tokenUrl: `${issuer}/oauth2/token`,
              scopes: accountPermissions,
            },
          },
        },
      },
    },
  });
}
