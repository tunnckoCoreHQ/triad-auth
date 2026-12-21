import { setTimeout as sleep } from "node:timers/promises";

export type Stage = {
  issuer: string;
  accounts: string;
};

// What the run did, for its report.
const limitedRequests: string[] = [];
export const ledger = {
  requests: 0,
  made: 0,
  deleted: 0,
  limited: 0,
  limitedRequests,
  unanswered: 0,
};

// The requests of one flow, newest last, so a failure shows what the issuer answered.
export type Trace = string[];

// Why a request got no answer: fetch puts the network error in the cause.
function unanswered(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  const detail =
    cause instanceof Error ? `${String(Reflect.get(cause, "code") ?? "")} ${cause.message}` : "";

  return `${error instanceof Error ? error.message : String(error)}: ${detail.trim()}`;
}

// Sends one request. Preview stages have no rate limits. Nightly and production allow a few
// sign-ups and sign-ins per minute from one address, so a refused request waits as long as the
// issuer asks and goes again. A GET that gets no answer at all goes again once.
export async function send(url: string, init: RequestInit, trace: Trace): Promise<Response> {
  const method = init.method ?? "GET";
  const { pathname } = new URL(url);
  let retried = false;
  for (let attempt = 1; ; attempt += 1) {
    ledger.requests += 1;
    let response: Response;
    try {
      response = await fetch(url, { redirect: "manual", ...init });
    } catch (error) {
      trace.push(`${method} ${pathname} → ${unanswered(error)}`);
      if (method !== "GET" || retried) {
        throw new Error(`${method} ${url}: ${unanswered(error)}`, { cause: error });
      }
      retried = true;
      ledger.unanswered += 1;
      await sleep(1_000);
      continue;
    }
    trace.push(`${method} ${pathname} → ${response.status}`);
    if (response.status !== 429 || attempt === 4) {
      return response;
    }
    ledger.limited += 1;
    ledger.limitedRequests.push(`${method} ${pathname}`);
    // The account API passes the refusal on without the header, so the wait is then a whole window.
    const header = response.headers.get("x-retry-after") ?? response.headers.get("retry-after");
    const seconds = header === null ? Number.NaN : Number(header);
    await sleep((Math.min(Number.isFinite(seconds) ? seconds : 60, 70) + 1) * 1_000);
  }
}

// Reads a JSON answer and fails with the status and body when it is not the expected one.
export async function json(
  response: Response,
  label: string,
  status: number | "ok" = 200,
): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (status === "ok" ? !response.ok : response.status !== status) {
    throw new Error(`${label}: HTTP ${response.status} ${text.slice(0, 400)}`);
  }
  const body: unknown = text ? JSON.parse(text) : {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error(`${label}: ${text.slice(0, 400)}`);
  }

  return { ...body };
}

// Reads one member of a JSON value.
export function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

export function text(value: unknown, key: string): string {
  const found = field(value, key);
  if (typeof found !== "string") {
    throw new Error(`no ${key} in ${JSON.stringify(value).slice(0, 300)}`);
  }

  return found;
}

type Body = { json?: unknown; form?: Record<string, string> };

// One browser on the Accounts app: it keeps the cookies that the Issuer sets and sends them back,
// as the pages of the Accounts app do with `credentials: "include"`. An agent without a browser calls from the
// issuer origin instead.
export class Browser {
  readonly stage: Stage;
  readonly trace: Trace;
  readonly origin: string;
  readonly cookies = new Map<string, string>();

  constructor(stage: Stage, trace: Trace, origin = stage.accounts) {
    this.stage = stage;
    this.trace = trace;
    this.origin = origin;
  }

  // A call from a page of the Accounts app. Fetch sends the Accounts app origin with it.
  async call(
    path: string,
    { method, ...body }: Body & { method?: string } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json", origin: this.origin };
    let payload: string | URLSearchParams | undefined;
    if (body.json !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body.json);
    } else if (body.form) {
      payload = new URLSearchParams(body.form);
    }

    return this.request(path, {
      method: method ?? (payload === undefined ? "GET" : "POST"),
      headers,
      body: payload,
    });
  }

  // A page load that the Accounts app starts with `location.assign`: no origin, and redirects stay visible.
  open(path: string): Promise<Response> {
    return this.request(path, { method: "GET", headers: {} });
  }

  // Where a page load leads: the Location header, or the URL that the issuer answers with.
  async destination(path: string): Promise<URL> {
    const response = await this.open(path);
    const location = response.headers.get("location");
    if (location) {
      return new URL(location, this.stage.issuer);
    }

    return new URL(text(await json(response, path), "url"), this.stage.issuer);
  }

  async post(path: string, value: unknown, label = path): Promise<Record<string, unknown>> {
    return json(await this.call(path, { json: value }), label);
  }

  // The account that the active session belongs to, or undefined when no session is active.
  async session(): Promise<string | undefined> {
    const response = await this.call("/api/auth/get-session");
    const body: unknown = await response.json();
    const id = field(field(body, "user"), "id");

    return typeof id === "string" ? id : undefined;
  }

  private async request(path: string, init: RequestInit & { headers: Record<string, string> }) {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie) {
      init.headers.cookie = cookie;
    }
    const response = await send(new URL(path, this.stage.issuer).href, init, this.trace);
    for (const header of response.headers.getSetCookie()) {
      this.keep(header);
    }

    return response;
  }

  private keep(header: string) {
    const [pair = "", ...attributes] = header.split(";").map((part) => part.trim());
    const split = pair.indexOf("=");
    const name = pair.slice(0, split);
    const value = pair.slice(split + 1);
    const expired = attributes.some((attribute) => {
      const [key = "", setting = ""] = attribute.split("=");
      if (key.toLowerCase() === "max-age") {
        return Number(setting) <= 0;
      }

      return key.toLowerCase() === "expires" && Date.parse(setting) <= Date.now();
    });
    if (expired || !value) {
      this.cookies.delete(name);
    } else {
      this.cookies.set(name, value);
    }
  }
}

// A call to the account API with a bearer token, as the Accounts app makes it.
export function accountApi(stage: Stage, token: string, trace: Trace) {
  return (method: string, path: string, body?: unknown) =>
    send(
      `${stage.issuer}/api/account${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          origin: stage.accounts,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      trace,
    );
}

export const encode = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(new Uint8Array(bytes)).toString("base64url");

export const random = (size = 32) => encode(crypto.getRandomValues(new Uint8Array(size)));

export async function pkce() {
  const verifier = random();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));

  return { verifier, challenge: encode(digest) };
}

// The claims of a JWT, unverified.
export function claims(token: string): Record<string, unknown> {
  const value: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());

  return typeof value === "object" && value !== null ? { ...value } : {};
}
