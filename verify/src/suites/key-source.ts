import assert from "node:assert/strict";

import {
  keyDocumentBytes,
  keyDocumentDigest,
  publicKeySchema,
} from "@tunnckocore/better-auth-key-source";

import { field, ledger, type Suite } from "../harness.ts";

const encode = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(new Uint8Array(bytes)).toString("base64url");

async function keyPair() {
  const keys = await crypto.subtle.generateKey("ML-DSA-65", true, ["sign", "verify"]);
  assert.ok("privateKey" in keys);
  const jwk: Record<string, unknown> = {
    ...(await crypto.subtle.exportKey("jwk", keys.publicKey)),
  };
  // The issuer takes the key members only.
  const publicKey = publicKeySchema.parse({ kty: jwk.kty, alg: jwk.alg, pub: jwk.pub });

  return { privateKey: keys.privateKey, publicKey };
}

async function json(response: Response, label: string): Promise<Record<string, unknown>> {
  const text = await response.text();
  assert.equal(response.status, 200, `${label}: HTTP ${response.status} ${text.slice(0, 400)}`);
  const body: unknown = JSON.parse(text);
  assert.ok(typeof body === "object" && body !== null, `${label}: ${text}`);

  return { ...body };
}

// A Key Identity Source signs in with a new Key Event Log, gets a token through Accounts and deletes the account.
export async function keySource(suite: Suite): Promise<void> {
  const { issuer, accounts } = suite.stage;
  const tab = await suite.tab();
  const post = (path: string, body: Record<string, unknown>, cookie = "") =>
    fetch(`${issuer}${path}`, {
      method: "POST",
      redirect: "manual",
      headers: { origin: issuer, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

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

  const cookie = await suite.step(tab, "a Key Identity Source signs in", async () => {
    const { nonce } = await json(await post("/api/auth/key-source/nonce", {}), "nonce");
    const message = {
      kind: "key-sign-in" as const,
      domain: new URL(issuer).host,
      nonce: String(nonce),
      issuedAt: new Date().toISOString(),
    };
    const signedIn = await post("/api/auth/key-source/sign-in", {
      inception: { event, signature: await sign(event) },
      message,
      signature: await sign({ ...message, accountId }),
    });
    const session = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    const identity = await json(signedIn, "key sign-in");
    assert.equal(identity.accountId, accountId);
    ledger.made += 1;
    const user = await json(
      await fetch(`${issuer}/api/auth/get-session`, { headers: { cookie: session } }),
      "session",
    );
    const userId = field(user.user, "id");
    assert.ok(typeof userId === "string" && userId === field(identity.user, "id"));
    await tab.show(
      `signed in as account ${accountId}\nthe issuer session belongs to user ${userId}`,
    );

    return session;
  });

  const bearer = await suite.step(tab, "Accounts gets a token for the key account", async () => {
    const client = await json(await fetch(`${accounts}/client.json`), "client metadata");
    const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
    const state = encode(crypto.getRandomValues(new Uint8Array(16)));
    const request = {
      client_id: String(client.client_id),
      redirect_uri: `${accounts}/callback`,
      resource: `${issuer}/api/account`,
    };
    const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const query = new URLSearchParams({
      ...request,
      response_type: "code",
      scope: String(client.scope),
      state,
      code_challenge: encode(challenge),
      code_challenge_method: "S256",
    });
    const authorization = await fetch(`${issuer}/api/auth/oauth2/authorize?${query}`, {
      headers: { cookie },
      redirect: "manual",
    });
    let destination = new URL(
      authorization.headers.get("location") ?? String((await json(authorization, "authorize")).url),
      issuer,
    );
    if (destination.pathname === "/consent") {
      const consent = await post(
        "/api/auth/oauth2/consent",
        { accept: true, scope: client.scope, oauth_query: destination.search.slice(1) },
        cookie,
      );
      destination = new URL(String((await json(consent, "consent")).url));
    }
    assert.equal(destination.origin + destination.pathname, `${accounts}/callback`);
    assert.equal(destination.searchParams.get("state"), state);

    const token = await json(
      await fetch(`${issuer}/api/auth/oauth2/token`, {
        method: "POST",
        headers: { origin: accounts },
        body: new URLSearchParams({
          ...request,
          grant_type: "authorization_code",
          code: destination.searchParams.get("code") ?? "",
          code_verifier: verifier,
        }),
      }),
      "token",
    );
    const headers = { authorization: `Bearer ${String(token.access_token)}`, origin: accounts };
    const { sessions } = await json(
      await fetch(`${issuer}/api/account/sessions`, { headers }),
      "sessions",
    );
    assert.ok(Array.isArray(sessions) && sessions.length === 1, JSON.stringify(sessions));
    await tab.show(`Accounts token scope: ${String(token.scope)}\nsessions: ${sessions.length}`);

    return headers;
  });

  await suite.step(tab, "the key account deletes", async () => {
    const removed = await fetch(`${issuer}/api/account`, { method: "DELETE", headers: bearer });
    assert.ok(removed.ok, `delete: HTTP ${removed.status} ${await removed.text()}`);
    const after = await fetch(`${issuer}/api/auth/get-session`, { headers: { cookie } });
    assert.equal(await after.text(), "null");
    ledger.deleted += 1;
    await tab.show(`account ${accountId} deleted; its issuer session is gone`);
  });
}
