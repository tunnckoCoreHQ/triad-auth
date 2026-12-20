import { setTimeout as sleep } from "node:timers/promises";

import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { installWallet } from "../flows.ts";
import { field, pace, type Suite, type Tab } from "../harness.ts";

type Input = Record<string, unknown>;
type Tool = { name: string; execute(input: Input, client: Input): Promise<unknown> };
type Component = {
  ref?: string;
  component?: string;
  label?: string;
  offPage?: boolean;
  disabled?: boolean;
  open?: boolean;
  buttons?: string[];
  confirm?: string;
};

declare global {
  interface Window {
    webmcp: Map<string, Tool>;
  }
}

// An agent drives Accounts with only the WebMCP tools that the page registers. The page gets a stand-in
// for document.modelContext, the browser API that extensions and computer use agents read tools from.
export async function webmcp(suite: Suite): Promise<void> {
  const tab = await suite.tab();
  const first = await tab.authenticator();
  await installWallet(tab, privateKeyToAccount(generatePrivateKey()));
  await tab.page.evaluateOnNewDocument(() => {
    window.webmcp = new Map();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        async registerTool(tool: Tool, options?: { signal?: AbortSignal }) {
          window.webmcp.set(tool.name, tool);
          options?.signal?.addEventListener("abort", () => window.webmcp.delete(tool.name));
        },
        unregisterTool(name: string) {
          window.webmcp.delete(name);
        },
      },
    });
  });
  const agent = new Agent(tab);

  await suite.step(tab, "the page registers its tools", async () => {
    await tab.goto(`${suite.stage.accounts}/`);
    const tools = await tab.page.evaluate(() => [...window.webmcp.keys()]);
    for (const name of ["snapshot", "act"]) {
      if (!tools.includes(name)) {
        throw new Error(`tools: ${tools.join(" ")}`);
      }
    }
  });
  await suite.step(tab, "the agent signs up with a passkey", async () => {
    await agent.press("Sign in with Triad");
    await tab.at("/sign-in");
    const input = await agent.seek("username", (c) => c.component === "input" && !c.offPage);
    await agent.act({ ref: input.ref, action: "setValue", args: ["gate-webmcp"] });
    await pace("signUp");
    await agent.press("Create passkey account");
    await tab.at("/consent");
  });
  await suite.step(tab, "the agent approves consent", async () => {
    await agent.press("Approve");
    await tab.at("/");
    await agent.seek("dashboard", named("Delete account"));
  });
  await suite.step(tab, "the agent turns on the passkey wallet", async () => {
    await agent.section("Passkeys");
    await agent.press("Enable wallet on");
    await tab.untilIn(
      40_000,
      () =>
        ![...document.querySelectorAll("button")].some((button) =>
          button.getAttribute("aria-label")?.startsWith("Enable wallet on"),
        ),
    );
  });
  await suite.step(tab, "the agent attaches a second passkey", async () => {
    await tab.authenticator("usb");
    await tab.removeAuthenticator(first);
    const input = await agent.seek("passkey name", (c) => c.component === "input" && !c.offPage);
    await agent.act({ ref: input.ref, action: "setValue", args: ["Agent key"] });
    await agent.press("Attach passkey");
    await agent.seek("the new passkey", named("Remove passkey Agent key"));
  });
  await suite.step(tab, "the agent attaches a wallet", async () => {
    await agent.section("Wallets");
    const attach = await agent.seek("Attach wallet", named("Attach wallet"));
    await agent.act({ ref: attach.ref, action: "press", args: ["EVM"] });
    await agent.seek("the new wallet", named("Remove wallet"));
  });
  for (const [section, trigger, action] of [
    ["Passkeys", "Remove passkey Agent key", "Remove passkey"],
    ["Wallets", "Remove wallet", "Remove wallet"],
  ] as const) {
    await suite.step(tab, `the agent confirms ${action.toLowerCase()}`, async () => {
      await agent.section(section);
      await agent.confirm(trigger, action);
      await tab.until(
        (wanted: string) =>
          ![...document.querySelectorAll("button")].some((button) =>
            button.getAttribute("aria-label")?.startsWith(wanted),
          ),
        trigger,
      );
    });
  }
  await suite.step(tab, "the agent finds the sessions", async () => {
    await agent.section("Sessions");
    await agent.seek("End session", named("End session"));
  });
  await suite.step(tab, "the agent deletes the account", async () => {
    await agent.section("Overview");
    await agent.confirm("Delete account", "Delete account");
    await tab.see("Sign in with Triad");
  });
}

const named = (text: string) => (c: Component) =>
  !c.offPage && !c.disabled && (c.label ?? "").toLowerCase().includes(text.toLowerCase());

// Calls the page's WebMCP tools as an agent would: `snapshot` to read, `act` to change.
class Agent {
  readonly #tab: Tab;

  constructor(tab: Tab) {
    this.#tab = tab;
  }

  async #call(name: string, input: Input): Promise<unknown> {
    const result = await this.#tab.page.evaluate(
      async (tool, given) => {
        const found = window.webmcp.get(tool);
        if (!found) {
          throw new Error(`no tool ${tool}: ${[...window.webmcp.keys()].join(" ")}`);
        }

        return JSON.stringify((await found.execute(given, {})) ?? null);
      },
      name,
      input,
    );
    const parsed: unknown = JSON.parse(result);
    const content = field(parsed, "content");
    const text = Array.isArray(content) ? field(content[0], "text") : undefined;
    if (typeof text !== "string") {
      return parsed;
    }
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async snapshot(): Promise<Component[]> {
    const result = await this.#call("snapshot", {});
    const components = Array.isArray(result) ? result : field(result, "components");
    if (!Array.isArray(components)) {
      throw new TypeError(`snapshot: ${JSON.stringify(result).slice(0, 500)}`);
    }

    return components.filter(
      (value): value is Component => typeof value === "object" && value !== null,
    );
  }

  async act(step: Component & { action: string; args?: string[] }): Promise<void> {
    const result = await this.#call("act", { steps: [step] }).catch((error: unknown) => {
      // A step that navigates ends the page that ran the tool.
      if (/context was destroyed|detached|navigat/i.test(String(error))) {
        return null;
      }
      throw error;
    });
    if (field(result, "error") || field(result, "ok") === false) {
      throw new Error(`act: ${JSON.stringify(result).slice(0, 600)}`);
    }
  }

  async seek(label: string, test: (component: Component) => boolean): Promise<Component> {
    const end = Date.now() + 30_000;
    let last: unknown;
    while (Date.now() < end) {
      try {
        const components = await this.snapshot();
        last = components;
        const hit = components.find(test);
        if (hit) {
          return hit;
        }
      } catch (error) {
        last = String(error);
      }
      await sleep(250);
    }
    throw new Error(`${label} never appeared: ${JSON.stringify(last).slice(0, 1500)}`);
  }

  async press(text: string): Promise<void> {
    const component = await this.seek(text, named(text));
    await this.act({ ref: component.ref, action: "press" });
  }

  async section(name: string): Promise<void> {
    const pattern = new RegExp(`^${name}\\s*\\d*$`);
    const button = await this.seek(
      `section ${name}`,
      (c) => !c.offPage && c.component === "button" && pattern.test(c.label ?? ""),
    );
    await this.act({ ref: button.ref, action: "press" });
    await this.#tab.at(name === "Overview" ? "/" : `/${name.toLowerCase()}`);
    await sleep(600);
  }

  // Presses `trigger`, then `action` in the dialog that opens.
  async confirm(trigger: string, action: string): Promise<void> {
    const button = await this.seek(trigger, named(trigger));
    await this.act({ ref: button.ref, action: "press" });
    await this.#tab.page.waitForSelector("[role=alertdialog]", { visible: true, timeout: 10_000 });
    const dialog = await this.seek(
      `the ${action} dialog`,
      (c) =>
        !c.offPage &&
        (c.buttons?.some((name) => name.toLowerCase() === action.toLowerCase()) ?? c.open === true),
    );
    await this.act({ ref: dialog.ref, action: "press", args: [action] });
  }
}
