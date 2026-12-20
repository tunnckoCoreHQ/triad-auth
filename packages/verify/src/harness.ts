// oxlint-disable unicorn/prefer-dom-node-text-content -- The checks read the text that a person sees, which only innerText gives.
import { mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import type {
  BrowserContext,
  CDPSession,
  ElementHandle,
  EvaluateFunc,
  HandleFor,
  Page,
  Viewport,
} from "puppeteer-core";

export type Stage = {
  issuer: string;
  accounts: string;
};

export const phone: Viewport = {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
export const desktop: Viewport = { width: 1280, height: 900 };

// Per minute and IP address, the issuer allows 10 passkey registrations, 20 passkey sign-ins and
// 5 client registrations. The gate sends everything from one address, so it spaces these out.
const gaps = { signUp: 7_000, signIn: 3_500, client: 13_000 };
const lastRequests = new Map<keyof typeof gaps, number>();

// What the run did, for its report.
const limitedRequests: string[] = [];
export const ledger = { made: 0, deleted: 0, limited: 0, limitedRequests };
// The longest wait that a rate-limited response asked for, in seconds.
let retryAfter = 0;

export async function pace(kind: keyof typeof gaps): Promise<void> {
  const wait = (lastRequests.get(kind) ?? 0) + gaps[kind] - Date.now();
  if (wait > 0) {
    await sleep(wait);
  }
  lastRequests.set(kind, Date.now());
}

export class Tab {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly errors: string[] = [];

  constructor(page: Page, cdp: CDPSession) {
    this.page = page;
    this.cdp = cdp;
    page.on("pageerror", (error) => this.errors.push(`${page.url()} :: ${String(error)}`));
    page.on("response", (response) => {
      if (response.status() === 429) {
        ledger.limited += 1;
        ledger.limitedRequests.push(
          `${response.request().method()} ${new URL(response.url()).pathname}`,
        );
        const headers = response.headers();
        const seconds = Number(headers["x-retry-after"] ?? headers["retry-after"]);
        retryAfter = Math.max(retryAfter, Number.isFinite(seconds) ? seconds : 60);
      }
    });
  }

  static async open(context: BrowserContext, viewport: Viewport): Promise<Tab> {
    const page = await context.newPage();
    await page.setViewport(viewport);
    const cdp = await page.createCDPSession();
    await cdp.send("WebAuthn.enable");

    return new Tab(page, cdp);
  }

  // A virtual passkey device. PRF lets its passkeys turn on a wallet.
  async authenticator(transport: "internal" | "usb" = "internal"): Promise<string> {
    const { authenticatorId } = await this.cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        ctap2Version: "ctap2_1",
        transport,
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        hasPrf: true,
        automaticPresenceSimulation: true,
      },
    });

    return authenticatorId;
  }

  async removeAuthenticator(authenticatorId: string): Promise<void> {
    await this.cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  }

  until<Params extends unknown[], Func extends EvaluateFunc<Params>>(
    check: Func,
    ...args: Params
  ): Promise<HandleFor<Awaited<ReturnType<Func>>>> {
    return this.untilIn(30_000, check, ...args);
  }

  // Polls from Node, so a page that navigates between two checks cannot end or hang the wait.
  async untilIn<Params extends unknown[], Func extends EvaluateFunc<Params>>(
    timeout: number,
    check: Func,
    ...args: Params
  ): Promise<HandleFor<Awaited<ReturnType<Func>>>> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const handle = await this.page.evaluateHandle(check, ...args).catch(() => undefined);
      const found =
        handle &&
        // oxlint-disable-next-line unicorn/prefer-native-coercion-functions -- Puppeteer sends the source of the function, and native Boolean has none.
        (await this.page.evaluate((value) => Boolean(value), handle).catch(() => false));
      if (handle && found) {
        return handle;
      }
      await handle?.dispose().catch(() => undefined);
      await sleep(120);
    }
    throw new Error(
      `waited ${timeout} ms for ${String(check).slice(0, 120)} ${JSON.stringify(args)}`,
    );
  }

  // Waits until `check` finds an element, then returns it.
  async element<Params extends unknown[]>(
    check: EvaluateFunc<Params>,
    ...args: Params
  ): Promise<ElementHandle> {
    const element = (await this.until(check, ...args)).asElement();
    if (!element) {
      throw new Error(`no element from ${String(check).slice(0, 120)}`);
    }

    // SAFETY: Each check finds its node with querySelectorAll, which returns elements only.
    return element as ElementHandle;
  }

  async goto(url: string): Promise<void> {
    await this.page.goto(url, { waitUntil: "networkidle2" });
  }

  async at(path: string): Promise<void> {
    await this.until((wanted: string) => location.pathname === wanted, path);
  }

  async see(text: string): Promise<void> {
    await this.until(
      (wanted: string) => document.body.innerText.toLowerCase().includes(wanted.toLowerCase()),
      text,
    );
  }

  // Puts the result of API calls in the tab, so that its screenshot records them.
  async show(text: string): Promise<void> {
    await this.page.setContent(
      '<pre style="font: 32px/1.5 monospace; white-space: pre-wrap; overflow-wrap: anywhere; margin: 32px"></pre>',
    );
    await this.page.$eval("pre", (pre, value) => (pre.textContent = value), text);
  }

  text(): Promise<string> {
    return this.page.evaluate(() => document.body?.innerText ?? "");
  }

  // Clicks the visible, enabled button or link whose text is `label` or whose accessible name starts with it.
  async press(label: string, scope = "body"): Promise<void> {
    const element = await this.element(
      (wanted: string, root: string) =>
        [...document.querySelectorAll<HTMLElement>(`${root} button, ${root} a`)].find(
          (element) =>
            !element.matches(":disabled") &&
            element.offsetParent !== null &&
            ((element.getAttribute("aria-label") ?? "")
              .toLowerCase()
              .startsWith(wanted.toLowerCase()) ||
              element.textContent.trim().toLowerCase() === wanted.toLowerCase()),
        ),
      label,
      scope,
    );
    await element.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await element.click();
  }

  // Opens a page of the account from the navigation.
  async section(path: string): Promise<void> {
    await this.until(
      (wanted: string) => document.querySelector(`nav a[href="${wanted}"]`) !== null,
      path,
    );
    await this.page.evaluate(
      (wanted) => document.querySelector<HTMLElement>(`nav a[href="${wanted}"]`)?.click(),
      path,
    );
    await this.at(path);
  }

  // Picks an item from the account menu.
  async menu(text: string): Promise<void> {
    await this.page.waitForSelector("[aria-label=Account]", { timeout: 30_000 });
    await this.page.click("[aria-label=Account]");
    const item = await this.element(
      (wanted: string) =>
        [...document.querySelectorAll("[role=menuitem]")].find((element) =>
          element.textContent.includes(wanted),
        ),
      text,
    );
    await item.click();
  }
}

export type Failure = {
  step: string;
  error: string;
  url: string;
  text: string;
  alerts: string;
  pageErrors: string[];
  screenshot: string;
};

export class Suite {
  readonly name: string;
  readonly stage: Stage;
  readonly context: BrowserContext;
  readonly directory: string;
  // Screenshots of screens, as [label, file] in the suite's folder. The checks are the proof.
  readonly shots: Array<[string, string]> = [];
  steps = 0;
  failure: Failure | undefined;

  constructor(name: string, stage: Stage, context: BrowserContext, output: string) {
    this.name = name;
    this.stage = stage;
    this.context = context;
    this.directory = `${output}/${name}`;
    mkdirSync(this.directory, { recursive: true });
  }

  tab(viewport = desktop, context = this.context): Promise<Tab> {
    return Tab.open(context, viewport);
  }

  // Runs one step. All requests come from one
  // address, so when the issuer rate-limits one of them, the step runs once more after the window.
  async step<T>(tab: Tab, label: string, action: () => Promise<T>): Promise<T> {
    let result: T;
    const limited = ledger.limited;
    try {
      try {
        result = await action();
      } catch (error) {
        if (ledger.limited === limited) {
          throw error;
        }
        const wait = Math.min(Math.max(retryAfter, 1), 70);
        console.log(`retry  ${this.name}: ${label}, after ${wait} s for the rate limit`);
        retryAfter = 0;
        await sleep((wait + 1) * 1_000);
        result = await action();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.failure = {
        step: label,
        error: message,
        url: tab.page.url(),
        text: (await tab.text().catch(() => "")).replaceAll(/\s*\n\s*/g, " | ").slice(0, 400),
        alerts: await tab.page
          .$$eval("[role=alert]", (nodes) =>
            nodes
              .map((node) =>
                node instanceof HTMLElement ? node.innerText : (node.textContent ?? ""),
              )
              .join(" | "),
          )
          .catch(() => ""),
        pageErrors: tab.errors,
        screenshot: await this.shot(tab, `FAILED ${label}`, true).catch(() => ""),
      };
      throw new Error(`${this.name}: ${label}: ${message}`, { cause: error });
    }
    this.steps += 1;
    console.log(`ok  ${this.name}: ${label}`);

    return result;
  }

  // Saves screenshots of a screen on a phone and on a desktop, for the report. Only the size
  // changes: changing the mobile or touch emulation would reload the page and lose its state. The
  // screen grows to the height of the page, so fixed bars sit at its bottom, as after scrolling.
  async view(tab: Tab, label: string): Promise<void> {
    const before = tab.page.viewport() ?? desktop;
    for (const [size, { width, height, deviceScaleFactor }] of [
      ["phone", phone],
      ["desktop", desktop],
    ] as const) {
      const screen = { ...before, width, height, deviceScaleFactor: deviceScaleFactor ?? 1 };
      await tab.page.setViewport(screen);
      await sleep(300);
      const page = await tab.page.evaluate(() => document.documentElement.scrollHeight);
      await tab.page.setViewport({ ...screen, height: Math.min(Math.max(height, page), 6_000) });
      await sleep(300);
      this.shots.push([`${label} on a ${size}`, await this.shot(tab, `${label} ${size}`)]);
    }
    await tab.page.setViewport(before);
  }

  // Saves a screenshot of what the tab shows and returns its file name.
  async shot(tab: Tab, label: string, fullPage = false): Promise<string> {
    const name = `${String(this.shots.length + 1).padStart(2, "0")}-${label.replaceAll(/\W+/g, "-")}.jpg`;
    await tab.page.screenshot({
      path: `${this.directory}/${name}`,
      quality: 80,
      fullPage,
    });

    return name;
  }
}

// Reads one member of a JSON value from the issuer or a page.
export function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}
