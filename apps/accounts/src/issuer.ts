import { origin } from "./auth";

export class IssuerError extends Error {
  override name = "IssuerError";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(body: unknown, fallback: string): string {
  const message = isRecord(body)
    ? (body.error_description ?? body.message ?? body.error)
    : undefined;

  return typeof message === "string" && message ? message : fallback;
}

// The sign-in screens act on the issuer session, so they send its cookies.
export async function issuer(path: string, fallback: string, body?: unknown): Promise<unknown> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    redirect: "error",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result: unknown = await response.json().catch(() => undefined);
  if (!response.ok || result === undefined) {
    throw new IssuerError(errorMessage(result, fallback), response.status);
  }

  return result;
}

export function destination(value: unknown, message: string): string {
  if (!isRecord(value) || typeof value.url !== "string" || !value.url) {
    throw new Error(message);
  }

  return value.url;
}
