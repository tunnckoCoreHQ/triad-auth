import { approve, createPasskeyAccount, deleteAccount } from "../flows.ts";
import { pace, type Suite, type Tab } from "../harness.ts";

// One browser, several accounts: each signs up, the browser switches between them, and each deletes.
export async function severalAccounts(suite: Suite): Promise<void> {
  const { accounts } = suite.stage;
  const tab = await suite.tab();
  const suffix = Date.now().toString(36).slice(-5);
  const names = [1, 2, 3, 4].map((count) => `gate-${count}-${suffix}`);
  let device = "";

  // A new device for each account, so that each one gets its own passkey.
  const newAccount = async (name: string) => {
    if (device) {
      await tab.removeAuthenticator(device);
    }
    device = await tab.authenticator();
    await createPasskeyAccount(tab, name);
    await approve(tab);
  };
  const toSignIn = async () => {
    await tab.at("/sign-in");
    await tab.see("Create passkey account");
  };
  const continueAs = async (name: string) => {
    await tab.press(`Continue as Passkey account ${name}`);
    await approve(tab);
  };

  await suite.step(tab, "an account signs up and deletes three times", async () => {
    await tab.goto(`${accounts}/`);
    for (const round of [1, 2, 3]) {
      await tab.press("Sign in with Triad");
      await toSignIn();
      await newAccount(`gate-gone-${round}-${suffix}`);
      await deleteAccount(tab);
    }
    await expectCookies(tab, 0);
    await tab.press("Sign in with Triad");
    await toSignIn();
    await expectListed(tab, []);
  });

  for (const [index, name] of names.entries()) {
    await suite.step(tab, `account ${index + 1} signs up and is listed`, async () => {
      await newAccount(name);
      await tab.until(
        (wanted: string) =>
          document.querySelector("[aria-label=Account]")?.textContent.includes(wanted),
        name,
      );
      await tab.menu("Add account");
      await toSignIn();
      await expectListed(tab, names.slice(0, index + 1));
    });
  }

  await suite.view(tab, "the sign-in page with four signed-in accounts");
  await suite.step(tab, "the browser continues as account 2", async () => {
    await continueAs(names[1] ?? "");
    await tab.until(
      (wanted: string) =>
        document.querySelector("[aria-label=Account]")?.textContent.includes(wanted),
      names[1],
    );
  });
  await suite.step(tab, "the account menu switches to account 1 and keeps the page", async () => {
    await tab.section("/sessions");
    await tab.menu(names[0] ?? "");
    await tab.until(
      (wanted: string) =>
        document.querySelector("[aria-label=Account]")?.textContent.includes(wanted),
      names[0],
    );
    await tab.at("/sessions");
  });
  await suite.step(tab, "account 1 deletes and leaves the list", async () => {
    await tab.section("/");
    await deleteAccount(tab);
    await expectCookies(tab, 3);
    await tab.press("Sign in with Triad");
    await toSignIn();
    await expectListed(tab, names.slice(1));
  });
  for (const [index, name] of names.slice(1, -1).entries()) {
    await suite.step(tab, `account ${index + 2} deletes and leaves the list`, async () => {
      await continueAs(name);
      await deleteAccount(tab);
      await expectCookies(tab, 2 - index);
      await tab.press("Sign in with Triad");
      await toSignIn();
      await expectListed(tab, names.slice(index + 2));
    });
  }
  // The device still holds the passkey of the last account, so it can sign in again.
  await suite.step(tab, "account 4 signs out and leaves the list", async () => {
    await continueAs(names[3] ?? "");
    await tab.press("Sign out");
    await tab.see("Sign in with Triad");
    await expectCookies(tab, 0);
    await tab.press("Sign in with Triad");
    await toSignIn();
    await expectListed(tab, []);
  });
  await suite.step(tab, "account 4 signs in with its passkey and deletes", async () => {
    await pace("signIn");
    await tab.press("Passkey");
    await approve(tab);
    await tab.until(
      (wanted: string) =>
        document.querySelector("[aria-label=Account]")?.textContent.includes(wanted),
      names[3],
    );
    await deleteAccount(tab);
    await expectCookies(tab, 0);
  });
}

// The accounts that the sign-in page offers to continue as.
async function expectListed(tab: Tab, wanted: string[]): Promise<void> {
  const listed = await tab.page.evaluate(() => {
    const panel = [...document.querySelectorAll("section, div")].findLast((element) =>
      /signed-in accounts|already signed in/i.test(element.querySelector("h2")?.textContent ?? ""),
    );

    return panel
      ? [...panel.querySelectorAll<HTMLElement>("li")].map((item) => item.textContent)
      : [];
  });
  if (
    listed.length !== wanted.length ||
    !wanted.every((name) => listed.some((item) => item.includes(name)))
  ) {
    throw new Error(`listed ${JSON.stringify(listed)}, wanted ${JSON.stringify(wanted)}`);
  }
}

// Each signed-in account keeps one multi-session cookie on the issuer.
async function expectCookies(tab: Tab, count: number): Promise<void> {
  const cookies = await tab.page.browserContext().cookies();
  const found = cookies.filter((cookie) => cookie.name.includes("_multi-")).length;
  if (found !== count) {
    throw new Error(`${found} account cookies, wanted ${count}`);
  }
}
