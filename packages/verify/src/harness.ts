import { type Account, cleanUp } from "./accounts.ts";
import { Browser, json, send, type Stage, type Trace } from "./http.ts";

export type Failure = { step: string; error: string; trace: Trace };

// One flow of the gate. Flows run at the same time, each with its own browsers and accounts.
export class Flow {
  readonly name: string;
  readonly stage: Stage;
  readonly trace: Trace = [];
  readonly accounts: Account[] = [];
  readonly browsers: Browser[] = [];
  steps = 0;
  failure: Failure | undefined;

  constructor(name: string, stage: Stage) {
    this.name = name;
    this.stage = stage;
  }

  // A new browser: its own cookies, so its own Triad sessions.
  browser(origin?: string): Browser {
    const browser = new Browser(this.stage, this.trace, origin);
    this.browsers.push(browser);

    return browser;
  }

  // Keeps an account, so a failed step deletes it.
  keep(account: Account): Account {
    this.accounts.push(account);

    return account;
  }

  async step<T>(label: string, action: () => Promise<T>): Promise<T> {
    const started = Date.now();
    try {
      const result = await action();
      this.steps += 1;
      console.log(`ok    ${this.name}: ${label} (${Date.now() - started} ms)`);

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.failure = { step: label, error: message, trace: this.trace.slice(-8) };
      console.log(`FAIL  ${this.name}: ${label}: ${message}`);
      throw new Error(`${this.name}: ${label}: ${message}`, { cause: error });
    }
  }

  async cleanUp(): Promise<void> {
    await cleanUp(this.accounts, this.browsers);
  }

  // Whether the Issuer answered any request of the flow with a server error.
  serverError(): boolean {
    return this.trace.some((line) => / → 5\d\d$/.test(line));
  }
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export type Client = { client_id: string };

// Registers a public client by dynamic client registration, as a third-party app does.
export async function registerClient(
  stage: Stage,
  trace: Trace,
  metadata: Record<string, unknown>,
): Promise<Client> {
  const body = await json(
    await send(
      `${stage.issuer}/api/auth/oauth2/register`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token_endpoint_auth_method: "none", ...metadata }),
      },
      trace,
    ),
    "client registration",
    "ok",
  );
  const id = body.client_id;
  check(typeof id === "string", `client registration: ${JSON.stringify(body)}`);

  return { client_id: id };
}
