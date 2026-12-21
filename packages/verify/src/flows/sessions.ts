import { createAuthenticator } from "authenticator";

import {
  api,
  apiJson,
  deleteAccount,
  openAccounts,
  signInWithPasskey,
  signUpWithPasskey,
} from "../accounts.ts";
import { check, type Flow } from "../harness.ts";
import { field, text } from "../http.ts";

// One account in five browsers. The first ends two chosen sessions, then all the others.
export async function sessions(flow: Flow): Promise<void> {
  const device = createAuthenticator(flow.stage.accounts);
  const browsers = Array.from({ length: 5 }, () => flow.browser());
  const [me, ...others] = browsers;
  check(me, "no browser");

  const account = await flow.step("the account signs up in browser 1", async () =>
    flow.keep(await signUpWithPasskey(me, device, "gate-sessions")),
  );
  await flow.step("the passkey signs in to browsers 2 to 5", async () => {
    // One after another, as a person does: each sign-in raises the counter of the passkey.
    for (const browser of others) {
      const id = await signInWithPasskey(browser, device);
      check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
    }
  });
  const list = async () => {
    const listed = field(await apiJson(account, "GET", "/sessions"), "sessions");
    check(Array.isArray(listed), `sessions: ${JSON.stringify(listed)}`);

    return listed.map((session) => ({
      id: text(session, "id"),
      current: field(session, "current") === true,
    }));
  };
  const signedIn = async () =>
    (
      await Promise.all(others.map(async (browser) => (await browser.session()) === account.id))
    ).filter(Boolean).length;

  const listed = await flow.step(
    "the Accounts app lists five Triad Sessions, one of them current",
    async () => {
      await openAccounts(account);
      const found = await list();
      check(
        found.length === 5 && found.filter(({ current }) => current).length === 1,
        JSON.stringify(found),
      );

      return found;
    },
  );
  await flow.step("two chosen Triad Sessions end", async () => {
    for (const { id } of listed.filter(({ current }) => !current).slice(0, 2)) {
      const ended = await api(account)("DELETE", `/sessions/${id}`);
      check(ended.status === 204, `DELETE /sessions/${id}: HTTP ${ended.status}`);
    }
    check((await list()).length === 3, "three sessions should be left");
    const left = await signedIn();
    check(left === 2, `${left} of browsers 2 to 5 are signed in, wanted 2`);
  });
  await flow.step("all other Triad Sessions end and browser 1 stays signed in", async () => {
    const ended = await api(account)("DELETE", "/sessions");
    check(ended.status === 204, `DELETE /sessions: HTTP ${ended.status}`);
    const found = await list();
    check(found.length === 1 && found[0]?.current, JSON.stringify(found));
    check((await signedIn()) === 0, "a browser of an ended session is still signed in");
    check((await me.session()) === account.id, "browser 1 was signed out");
  });
  await flow.step("the account deletes", () => deleteAccount(account));
}
