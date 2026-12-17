import assert from "node:assert/strict";
import test from "node:test";

import { callbackCode, challenge, clientMetadata, randomValue } from "../src/protocol.ts";
import { shortId } from "../src/utils.ts";

const read = (query: string) =>
  callbackCode(new URLSearchParams(query), "abc", "https://issuer.example");

void test("the public client has one exact stage callback", () => {
  const origin = "https://app.pr-123.nightly.triad-auth.wgw.lol";
  const metadata = clientMetadata(origin);
  assert.equal(metadata.client_id, `${origin}/client.json`);
  assert.deepEqual(metadata.redirect_uris, [`${origin}/callback`]);
  assert.equal(metadata.token_endpoint_auth_method, "none");
});

void test("PKCE uses S256 and unpadded URL-safe values", async () => {
  assert.match(randomValue(), /^[a-zA-Z0-9_-]{43}$/);
  assert.equal(
    await challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

void test("rejects ambiguous, denied and mismatched responses before exchanging codes", () => {
  assert.equal(read("state=abc&code=123"), "123");
  for (const query of [
    "state=abc",
    "state=def&code=123",
    "code=123",
    "state=abc&code=123&iss=wrong",
    "state=abc&code=123&code=456",
    "state=abc&state=abc&code=123",
    "state=abc&code=123&error=denied",
  ]) {
    assert.throws(() => read(query));
  }
});

void test("long IDs keep their prefix and both ends, and URLs stay whole", () => {
  assert.equal(shortId(`acc_${"a".repeat(58)}bcdef0`), "acc_aaaaaa…bcdef0");
  assert.equal(shortId(`pid_google_${"a".repeat(58)}bcdef0`), "pid_google_aaaaaa…bcdef0");
  assert.equal(shortId("0x5f3a9b7c1d2e3f405162738495a6b7c8d9e0f1a2"), "0x5f3a9b…e0f1a2");
  assert.equal(shortId("ada@example.com"), "ada@example.com");
  const client = "https://accounts.example.com.evil.example/client.json";
  assert.equal(shortId(client), client);
});
