import type { Protocol } from "puppeteer-core";

import { approve, createPasskeyAccount, deleteAccount } from "../flows.ts";
import { desktop, pace, type Suite, type Tab } from "../harness.ts";

// One account in five browsers. The first ends two chosen sessions, then all the others.
export async function sessions(suite: Suite): Promise<void> {
  const { accounts } = suite.stage;
  let credential: Protocol.WebAuthn.Credential | undefined;

  // Each browser has its own cookies and a copy of the one passkey.
  const signIn = async (tab: Tab) => {
    const device = await tab.authenticator();
    await tab.goto(`${accounts}/`);
    await tab.press("Sign in with Triad");
    await tab.at("/sign-in");
    if (credential) {
      // The counter goes up, as a real passkey's would.
      credential.signCount += 10;
      await tab.cdp.send("WebAuthn.addCredential", { authenticatorId: device, credential });
      await pace("signIn");
      await tab.press("Passkey");
    } else {
      await createPasskeyAccount(tab, "gate-sessions");
    }
    await approve(tab);
    if (!credential) {
      const { credentials } = await tab.cdp.send("WebAuthn.getCredentials", {
        authenticatorId: device,
      });
      credential = credentials[0];
    }
  };

  const me = await suite.tab();
  await suite.step(me, "the account signs up in browser 1", () => signIn(me));
  const others: Tab[] = [];
  for (let count = 2; count <= 5; count += 1) {
    const other = await suite.tab(desktop, await suite.context.browser().createBrowserContext());
    others.push(other);
    await suite.step(other, `the account signs in to browser ${count}`, () => signIn(other));
  }

  await suite.step(me, "five sessions are listed", async () => {
    // A new load, because the account page keeps the sessions it loaded.
    await me.goto(`${accounts}/sessions`);
    await me.until(() => document.querySelectorAll("main li").length === 5);
  });
  await suite.step(me, "select all takes the four other sessions", async () => {
    await me.page.evaluate(() => document.querySelector<HTMLElement>("main label")?.click());
    await me.until(() => document.querySelector("main label")?.textContent.includes("4 selected"));
  });
  await suite.step(me, "two sessions are selected", async () => {
    await me.page.evaluate(() => document.querySelector<HTMLElement>("main label")?.click());
    await me.until(() => document.querySelector("main label")?.textContent.includes("Select all"));
    for (const index of [0, 1]) {
      await me.page.evaluate(
        (at) => document.querySelectorAll<HTMLElement>("main li [role=checkbox]")[at]?.click(),
        index,
      );
      await me.see(`${index + 1} selected`);
    }
  });
  await suite.view(me, "the sessions page with two sessions selected");
  await suite.step(me, "the two selected sessions end", async () => {
    await me.press("End 2 sessions", "main");
    await me.page.waitForSelector("[role=alertdialog]", { visible: true });
    await me.press("End 2 sessions", "[role=alertdialog]");
    await me.until(() => document.querySelectorAll("main li").length === 3);
    await me.until(() => !document.querySelector("[role=alertdialog]"));
  });
  await suite.step(me, "all other sessions end", async () => {
    await me.press("End all other sessions", "main");
    await me.page.waitForSelector("[role=alertdialog]", { visible: true });
    await me.press("End all others", "[role=alertdialog]");
    await me.until(() => document.querySelectorAll("main li").length === 1);
    await me.until(
      () => !/End all|Select all/.test(document.querySelector("main")?.textContent ?? ""),
    );
  });
  for (const [index, other] of others.entries()) {
    await suite.step(other, `browser ${index + 2} is signed out`, async () => {
      await other.goto(`${accounts}/sessions`);
      await other.see("This account was signed out");
    });
  }
  await suite.step(me, "browser 1 stays signed in", async () => {
    await me.goto(`${accounts}/sessions`);
    await me.until(() => document.querySelectorAll("main li").length === 1);
  });
  await suite.step(me, "the account deletes", async () => {
    await me.section("/");
    await deleteAccount(me);
  });
  await Promise.all(others.map((other) => other.page.browserContext().close()));
}
