import { createAuthenticator } from "authenticator";

import { accountsToken, api, deleteAccount, openAccounts, signUpWithPasskey } from "../accounts.ts";
import { check, type Flow } from "../harness.ts";
import { claims } from "../http.ts";

// The Accounts app renews a refused access token in the background, with the time of the real sign-in
// (apps/accounts/src/account.ts request and device-sessions.ts renewAccess).
export async function renew(flow: Flow): Promise<void> {
  const browser = flow.browser();
  const account = await flow.step("a passkey account signs up", async () =>
    flow.keep(
      await signUpWithPasskey(browser, createAuthenticator(flow.stage.accounts), "gate-renew"),
    ),
  );
  const before = await flow.step("the Accounts app gets a token after Consent", () =>
    openAccounts(account),
  );
  await flow.step("a refused token renews from the session without a new sign-in", async () => {
    // The issuer refuses a token with a broken signature exactly as it refuses an expired one.
    const [head, body] = before.split(".");
    account.token = `${head}.${body}.${"A".repeat(86)}`;
    const refused = await api(account)("GET", "/sessions");
    check(
      refused.status === 401 && refused.headers.get("www-authenticate")?.includes("invalid_token"),
      `the broken token got HTTP ${refused.status} ${refused.headers.get("www-authenticate")}`,
    );
    const { token, consented } = await accountsToken(browser, "select_account");
    check(!consented, "the renewal asked for consent again");
    account.token = token;
    const [old, renewed] = [claims(before), claims(token)];
    check(
      renewed.triad_auth_time === old.triad_auth_time && Number(renewed.iat) >= Number(old.iat),
      `before ${JSON.stringify(old)}, after ${JSON.stringify(renewed)}`,
    );
    const sessions = await api(account)("GET", "/sessions");
    check(sessions.status === 200, `the renewed token got HTTP ${sessions.status}`);
  });
  await flow.step("the account deletes", () => deleteAccount(account));
}
