import { setTimeout as sleep } from "node:timers/promises";

import { createRemoteJWKSet, jwtVerify } from "jose";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import {
  type Account,
  authorize,
  deleteAccount,
  openAccounts,
  signInWithWallet,
} from "../accounts.ts";
import { check, type Flow, registerClient } from "../harness.ts";
import { accountApi, json, ledger, pkce, random, send, text } from "../http.ts";

const callback = "https://example.com/callback";

async function walletAccount(flow: Flow): Promise<Account> {
  const browser = flow.browser();
  const id = await signInWithWallet(browser, privateKeyToAccount(generatePrivateKey()));
  ledger.made += 1;

  return flow.keep({ id, browser });
}

// A Client Application signs an account in with an authorization code, PKCE and Consent.
export async function authorizationCode(flow: Flow): Promise<void> {
  const { stage, trace } = flow;
  const app = await flow.step("a Client Application registers", () =>
    registerClient(stage, trace, {
      client_name: "Field Notes Reader",
      redirect_uris: [callback],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      scope: "openid",
    }),
  );
  const account = await flow.step("an EVM wallet signs in", () => walletAccount(flow));

  const request = async () => {
    const { verifier, challenge } = await pkce();
    const state = random();
    const query = new URLSearchParams({
      response_type: "code",
      client_id: app.client_id,
      redirect_uri: callback,
      scope: "openid",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const result = await authorize(account.browser, `/api/auth/oauth2/authorize?${query}`);
    const { url } = result;
    check(
      url.origin + url.pathname === callback &&
        url.searchParams.get("state") === state &&
        url.searchParams.get("iss") === `${stage.issuer}/api/auth`,
      `the authorization ended at ${url.href.slice(0, 300)}`,
    );

    return { ...result, verifier, code: url.searchParams.get("code") ?? "" };
  };
  const exchange = (code: string, verifier: string) =>
    send(
      `${stage.issuer}/api/auth/oauth2/token`,
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: app.client_id,
          redirect_uri: callback,
          code,
          code_verifier: verifier,
        }),
      },
      trace,
    );

  const tokens = await flow.step("the Client Application gets a code after Consent", async () => {
    const shown = await json(
      await account.browser.call(
        `/api/auth/oauth2/public-client?${new URLSearchParams({ client_id: app.client_id })}`,
      ),
      "public client",
    );
    check(shown.client_name === "Field Notes Reader", `consent shows ${JSON.stringify(shown)}`);
    const first = await request();
    check(first.consented, "the issuer asked for no consent");

    return json(await exchange(first.code, first.verifier), "token");
  });
  await flow.step("the ID token verifies and userinfo names the same subject", async () => {
    const keys = createRemoteJWKSet(new URL(`${stage.issuer}/api/auth/jwks`));
    const { payload } = await jwtVerify(text(tokens, "id_token"), keys, {
      audience: app.client_id,
      issuer: `${stage.issuer}/api/auth`,
    });
    const userinfo = await json(
      await send(
        `${stage.issuer}/api/auth/oauth2/userinfo`,
        { headers: { authorization: `Bearer ${text(tokens, "access_token")}` } },
        trace,
      ),
      "userinfo",
    );
    check(payload.sub && userinfo.sub === payload.sub, `userinfo ${JSON.stringify(userinfo)}`);
    check(payload.sub !== account.id, "the app sees the account identifier, not its own subject");
  });
  await flow.step("a second request skips Consent and needs its PKCE verifier", async () => {
    const second = await request();
    check(!second.consented, "the issuer asked for consent again");
    const refused = await exchange(second.code, (await pkce()).verifier);
    check(
      refused.status === 400 || refused.status === 401,
      `a wrong verifier got HTTP ${refused.status}`,
    );
  });
  await flow.step("the account deletes", async () => {
    await openAccounts(account);
    await deleteAccount(account);
  });
}

// A CLI signs in by Device Code. The account approves its Device Request in the Accounts app.
export async function deviceCode(flow: Flow): Promise<void> {
  const { stage, trace } = flow;
  const resource = `${stage.issuer}/api/account`;
  const cli = await flow.step("a CLI registers for device codes", () =>
    registerClient(stage, trace, {
      client_name: "Release CLI",
      redirect_uris: [callback],
      grant_types: ["urn:ietf:params:oauth:grant-type:device_code"],
      scope: "sessions:read",
    }),
  );
  const form = (path: string, body: Record<string, string>) =>
    send(
      `${stage.issuer}/api/auth${path}`,
      { method: "POST", body: new URLSearchParams({ client_id: cli.client_id, ...body }) },
      trace,
    );
  const code = await flow.step("the CLI starts a Device Request with a User Code", async () => {
    const issued = await json(
      await form("/device/code", { scope: "sessions:read", resource }),
      "device code",
    );
    check(
      text(issued, "verification_uri").startsWith(`${stage.accounts}/device`),
      `verification URI ${String(issued.verification_uri)}`,
    );

    return issued;
  });
  const account = await flow.step("an EVM wallet signs in", () => walletAccount(flow));
  await flow.step("the account approves the User Code in the Accounts app", async () => {
    const userCode = text(code, "user_code").replace("-", "").toUpperCase();
    const { url, consented } = await authorize(
      account.browser,
      `/api/auth/oauth2/authorize?${new URLSearchParams({ user_code: userCode })}`,
    );
    check(consented, "the issuer asked for no consent");
    check(url.searchParams.get("status") === "approved", `approval ended at ${url.href}`);
  });
  await flow.step("the CLI gets a token that reads sessions only", async () => {
    const interval = Number(code.interval ?? 5);
    let token: Record<string, unknown> | undefined;
    for (let attempt = 0; attempt < 4 && !token; attempt += 1) {
      const response = await form("/oauth2/token", {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: text(code, "device_code"),
        resource,
      });
      const body = await json(response, "device token", response.ok ? response.status : 400);
      if (response.ok) {
        token = body;
      } else {
        // The device waits the interval between polls, as RFC 8628 asks.
        check(
          ["authorization_pending", "slow_down"].includes(String(body.error)),
          JSON.stringify(body),
        );
        await sleep(interval * 1_000);
      }
    }
    check(token, "the CLI got no token");
    const call = accountApi(stage, text(token, "access_token"), trace);
    const [sessions, apps] = [
      (await call("GET", "/sessions")).status,
      (await call("GET", "/apps")).status,
    ];
    check(
      sessions === 200 && apps === 403,
      `with sessions:read the CLI got sessions ${sessions} and apps ${apps}`,
    );
  });
  await flow.step("the account deletes", async () => {
    await openAccounts(account);
    await deleteAccount(account);
  });
}
