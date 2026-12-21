import {
  keyDocumentBytes,
  keyDocumentDigest,
  publicKeySchema,
} from "@tunnckocore/better-auth-key-source";

import { type Account, apiJson, deleteAccount, openAccounts } from "../accounts.ts";
import { check, type Flow } from "../harness.ts";
import { type Browser, encode, field, ledger } from "../http.ts";

async function keyPair() {
  const keys = await crypto.subtle.generateKey("ML-DSA-65", true, ["sign", "verify"]);
  check("privateKey" in keys, "no ML-DSA-65 key pair");
  const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  // The issuer takes the key members only.
  const publicKey = publicKeySchema.parse({
    kty: jwk.kty,
    alg: jwk.alg,
    pub: field(jwk, "pub"),
  });

  return { privateKey: keys.privateKey, publicKey };
}

// A Key Identity Source: an agent with an ML-DSA-65 key and a Key Event Log, without a browser.
export async function keyIdentity(browser: Browser) {
  const current = await keyPair();
  const next = await keyPair();
  const sign = async (document: Parameters<typeof keyDocumentBytes>[0]) =>
    encode(await crypto.subtle.sign("ML-DSA-65", current.privateKey, keyDocumentBytes(document)));
  const event = {
    kind: "inception" as const,
    sequence: 0 as const,
    publicKey: current.publicKey,
    nextKeyDigest: await keyDocumentDigest(next.publicKey),
  };
  const accountId = await keyDocumentDigest(event);
  let incepted = false;

  // Signs in, and on the first sign-in incepts the account. It returns the session's account.
  async function signIn(into = browser): Promise<string> {
    const { nonce } = await into.post("/api/auth/key-source/nonce", {}, "key nonce");
    const message = {
      kind: "key-sign-in" as const,
      domain: new URL(into.stage.issuer).host,
      nonce: String(nonce),
      issuedAt: new Date().toISOString(),
    };
    const identity = await into.post(
      "/api/auth/key-source/sign-in",
      {
        ...(incepted ? { accountId } : { inception: { event, signature: await sign(event) } }),
        message,
        signature: await sign({ ...message, accountId }),
      },
      "key sign-in",
    );
    check(identity.accountId === accountId, `signed in as ${JSON.stringify(identity.accountId)}`);
    if (!incepted) {
      incepted = true;
      ledger.made += 1;
    }
    const id = await into.session();
    check(id && id === field(identity.user, "id"), `the session belongs to ${id}`);

    return id;
  }

  return { accountId, signIn };
}

// A Key Identity Source signs in, the Accounts app gets a token for it, and the account deletes.
export async function keySource(flow: Flow): Promise<void> {
  const browser = flow.browser(flow.stage.issuer);
  const key = await keyIdentity(browser);

  const account: Account = await flow.step("a Key Identity Source signs in", async () =>
    flow.keep({ id: await key.signIn(), browser }),
  );
  await flow.step("the Accounts app gets a token for the key account", async () => {
    await openAccounts(account);
    const sessions = field(await apiJson(account, "GET", "/sessions"), "sessions");
    check(
      Array.isArray(sessions) && sessions.length === 1,
      `sessions: ${JSON.stringify(sessions)}`,
    );
  });
  await flow.step("the key signs in again with its account identifier", async () => {
    const id = await key.signIn(flow.browser(flow.stage.issuer));
    check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
    const sessions = field(await apiJson(account, "GET", "/sessions"), "sessions");
    check(
      Array.isArray(sessions) && sessions.length === 2,
      `sessions: ${JSON.stringify(sessions)}`,
    );
  });
  await flow.step("the key account deletes", () => deleteAccount(account));
}
