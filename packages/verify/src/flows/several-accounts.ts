import { createAuthenticator } from "authenticator";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import {
  type Account,
  accountsToken,
  deleteAccount,
  signInWithWallet,
  signUpWithPasskey,
} from "../accounts.ts";
import { check, type Flow } from "../harness.ts";
import { type Browser, field, ledger, text } from "../http.ts";

type Signed = { account: string; token: string };

// The accounts that the browser is signed in to (device-sessions.ts loadSessions). Listing also
// drops the cookie of an account that is gone.
async function listed(browser: Browser): Promise<Signed[]> {
  const sessions: unknown = await (
    await browser.call("/api/auth/multi-session/list-device-sessions")
  ).json();
  check(Array.isArray(sessions), `device sessions: ${JSON.stringify(sessions)}`);

  return sessions.map((item) => ({
    account: text(field(item, "user"), "id"),
    token: text(field(item, "session"), "token"),
  }));
}

function same(found: Signed[], wanted: Account[]): boolean {
  return (
    found.length === wanted.length &&
    wanted.every(({ id }) => found.some(({ account }) => account === id))
  );
}

// Each signed-in account keeps one multi-session cookie on the issuer.
function cookies(browser: Browser): number {
  return [...browser.cookies.keys()].filter((name) => name.includes("_multi-")).length;
}

// One browser, several accounts: two passkey accounts and a wallet account sign in, the browser
// switches between them, one signs out and comes back, and each deletes.
export async function severalAccounts(flow: Flow): Promise<void> {
  const browser = flow.browser();
  const owner = privateKeyToAccount(generatePrivateKey());
  const suffix = Date.now().toString(36).slice(-5);

  const accounts = await flow.step(
    "two passkey accounts and a wallet account sign in",
    async () => {
      const first = flow.keep(
        await signUpWithPasskey(
          browser,
          createAuthenticator(flow.stage.accounts),
          `gate-1-${suffix}`,
        ),
      );
      const second = flow.keep(
        await signUpWithPasskey(
          browser,
          createAuthenticator(flow.stage.accounts),
          `gate-2-${suffix}`,
        ),
      );
      const wallet = flow.keep({ id: await signInWithWallet(browser, owner), browser });
      ledger.made += 1;
      const found = await listed(browser);
      check(same(found, [first, second, wallet]), `listed ${JSON.stringify(found)}`);
      check((await browser.session()) === wallet.id, "the last sign-in is not the active account");

      return [first, second, wallet] as const;
    },
  );
  const [first, second, wallet] = accounts;
  const switchTo = async (account: Account) => {
    const session = (await listed(browser)).find(({ account: id }) => id === account.id);
    check(session, `${account.id} is not signed in`);
    await browser.post("/api/auth/multi-session/set-active", { sessionToken: session.token });
    check((await browser.session()) === account.id, `the active account is not ${account.id}`);

    return session;
  };
  await flow.step("the Accounts app opens each account after account selection", async () => {
    for (const account of accounts) {
      await switchTo(account);
      const { token, chose } = await accountsToken(browser, "select_account");
      check(chose, "the issuer showed no account choice");
      account.token = token;
    }
  });
  await flow.step("the wallet account signs out and leaves the list", async () => {
    const session = await switchTo(wallet);
    await browser.post("/api/auth/multi-session/revoke", { sessionToken: session.token });
    check(same(await listed(browser), [first, second]), "the wallet account is still listed");
  });
  await flow.step("each passkey account deletes and leaves the list", async () => {
    await deleteAccount(first);
    check(
      same(await listed(browser), [second]) && cookies(browser) === 1,
      "the deleted account is still listed",
    );
    await deleteAccount(second);
    check(
      same(await listed(browser), []) && cookies(browser) === 0,
      "a deleted account is still listed",
    );
  });
  await flow.step("the wallet signs in again and deletes", async () => {
    const id = await signInWithWallet(browser, owner);
    check(id === wallet.id, `signed in to ${id}, wanted ${wallet.id}`);
    wallet.token = (await accountsToken(browser)).token;
    await deleteAccount(wallet);
    check(
      same(await listed(browser), []) && cookies(browser) === 0,
      "the wallet account is still listed",
    );
  });
}
