import assert from "node:assert/strict";
import test from "node:test";

import {
  PASSKEY_USERNAME_PATTERN,
  normalizePasskeyUsername,
  passkeyAccountSubject,
  passkeyWebAuthnUserId,
} from "../src/passkey-username.ts";

void test("the input pattern compiles under the v flag that browsers use", () => {
  const input = new RegExp(`^(?:${PASSKEY_USERNAME_PATTERN})$`, "v");

  for (const value of ["alice", "Alice-01", "a-b", "x".repeat(24)]) {
    assert.ok(input.test(value), value);
  }
  for (const value of ["", "ab", "-alice", "alice_1", "x".repeat(25), "al ice"]) {
    assert.ok(!input.test(value), value);
  }
});

void test("usernames normalize to lowercase", () => {
  assert.equal(normalizePasskeyUsername("  Alice-01 "), "alice-01");
  assert.throws(() => normalizePasskeyUsername("-alice"));
});

void test("the WebAuthn user ID is the digest behind the account subject", async () => {
  const canonical = "alice_k3m9p2";
  const subject = await passkeyAccountSubject(canonical);
  const userId = await passkeyWebAuthnUserId(canonical);

  assert.match(subject, /^acc_[0-9a-f]{64}$/);
  assert.equal(Buffer.from(userId, "base64url").toString("hex"), subject.slice(4));
});
