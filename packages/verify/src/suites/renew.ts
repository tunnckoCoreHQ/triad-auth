import { approve, deleteAccount, signUp } from "../flows.ts";
import type { Suite, Tab } from "../harness.ts";

const claims = (tab: Tab) =>
  tab.page.evaluate(() => {
    const token = sessionStorage.getItem("triad.access") ?? "";
    const body = token.split(".")[1] ?? "";
    const parsed: unknown = JSON.parse(atob(body.replaceAll("-", "+").replaceAll("_", "/")));

    return typeof parsed === "object" && parsed !== null
      ? {
          authTime: Reflect.get(parsed, "triad_auth_time"),
          issuedAt: Number(Reflect.get(parsed, "iat")),
        }
      : { authTime: undefined, issuedAt: 0 };
  });

// Accounts renews an expired access token in the background, with the time of the real sign-in.
export async function renew(suite: Suite): Promise<void> {
  const tab = await suite.tab();
  await tab.authenticator();

  await suite.step(tab, "a passkey account signs up", async () => {
    await signUp(tab, suite.stage, "gate-renew");
    await approve(tab);
  });
  await suite.step(tab, "an expired access token renews by itself", async () => {
    const before = await claims(tab);
    // The issuer refuses a token with a broken signature exactly as it refuses an expired one.
    await tab.page.evaluate(() => {
      const [head, body] = (sessionStorage.getItem("triad.access") ?? "").split(".");
      sessionStorage.setItem("triad.access", `${head}.${body}.${"A".repeat(86)}`);
    });
    await tab.page.reload();
    await tab.until(() => /delete account|sign in again/i.test(document.body.textContent));
    if (!/delete account/i.test(await tab.text())) {
      throw new Error("the account asks to sign in again");
    }
    const after = await claims(tab);
    const broken = await tab.page.evaluate(() =>
      sessionStorage.getItem("triad.access")?.endsWith("A".repeat(86)),
    );
    if (broken || after.authTime !== before.authTime || after.issuedAt < before.issuedAt) {
      throw new Error(`before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
    }
  });
  await suite.step(tab, "the account deletes", () => deleteAccount(tab));
}
