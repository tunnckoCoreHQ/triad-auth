import { approve, deleteAccount, signUp } from "../flows.ts";
import type { Suite } from "../harness.ts";

// Labels that the passkeys page shows for each key type in the menu.
const choices = [
  ["ML-DSA-65", "ML-DSA-65, post-quantum"],
  ["ML-DSA-44", "ML-DSA-44, post-quantum"],
  ["ML-DSA-87", "ML-DSA-87, post-quantum"],
  ["P-256", "P-256"],
] as const;

// Chromium 155 and later makes ML-DSA passkeys, so Automatic gives ML-DSA-65 and each menu choice works.
export async function keyTypes(suite: Suite): Promise<void> {
  const tab = await suite.tab();
  let device = await tab.authenticator();

  await suite.step(tab, "a passkey account signs up", async () => {
    await signUp(tab, suite.stage, "gate-key-types");
    await approve(tab);
  });
  await suite.step(tab, "the automatic passkey is ML-DSA-65", async () => {
    await tab.section("/passkeys");
    await tab.see("ML-DSA-65, post-quantum");
  });

  for (const [index, [keyType, label]] of choices.entries()) {
    const name = `Key ${index + 1}`;
    // A new device, because a device holds one passkey per account.
    await tab.removeAuthenticator(device);
    device = await tab.authenticator("usb");
    await suite.step(tab, `the key type menu makes a ${keyType} passkey`, async () => {
      await tab.goto(`${suite.stage.accounts}/passkeys`);
      await tab.page.waitForSelector("[aria-label='Key type']", { timeout: 30_000 });
      await tab.page.type("main input", name);
      await tab.page.click("[aria-label='Key type']");
      const option = await tab.element(
        (wanted: string) =>
          [...document.querySelectorAll("[role=option]")].find((element) =>
            element.textContent.startsWith(wanted),
          ),
        keyType,
      );
      await option.click();
      await tab.until(
        (wanted: string) =>
          document.querySelector("[aria-label='Key type']")?.textContent.includes(wanted),
        keyType,
      );
      await tab.press("Attach passkey");
      const row = await tab.untilIn(
        70_000,
        (wanted: string, type: string) =>
          (
            [...document.querySelectorAll("main li")].find((item) =>
              item.textContent.includes(wanted),
            ) ??
            [...document.querySelectorAll("[role=alert]")].find((alert) =>
              alert.textContent.includes(type),
            )
          )?.textContent,
        name,
        keyType,
      );
      const text = String(await row.jsonValue());
      if (!text.includes(name) || !text.includes(label)) {
        throw new Error(`${keyType}: ${text}`);
      }
    });
  }

  await suite.step(tab, "the account deletes", async () => {
    await tab.section("/");
    await deleteAccount(tab);
  });
}
