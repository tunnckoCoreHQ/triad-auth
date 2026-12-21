import assert from "node:assert/strict";
import test from "node:test";

import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";

import { createAuthenticator, KEY_TYPES, type KeyType } from "../src/index.ts";

const ORIGIN = "https://app.auth.example.com";
const RP_ID = "auth.example.com";
const USER_ID = "qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo";
const ALL = Object.values(KEY_TYPES).map((alg) => ({ alg }));

function prfResult(results: unknown): Uint8Array | undefined {
  const prf =
    typeof results === "object" && results !== null ? Reflect.get(results, "prf") : undefined;
  const values = typeof prf === "object" && prf !== null ? Reflect.get(prf, "results") : undefined;
  const first =
    typeof values === "object" && values !== null ? Reflect.get(values, "first") : undefined;

  return first instanceof Uint8Array ? first : undefined;
}

for (const keyType of Object.keys(KEY_TYPES) as KeyType[]) {
  void test(`makes a ${keyType} passkey that verifies at registration and sign-in`, async () => {
    const algorithm = KEY_TYPES[keyType];
    const authenticator = createAuthenticator(ORIGIN, [algorithm]);
    const created = authenticator.register({
      challenge: "cmVnaXN0ZXI",
      rp: { id: RP_ID },
      user: { id: USER_ID },
      pubKeyCredParams: ALL,
    });
    // SAFETY: The authenticator returns the JSON shape of a WebAuthn registration.
    const registration = await verifyRegistrationResponse({
      response: created as RegistrationResponseJSON,
      expectedChallenge: "cmVnaXN0ZXI",
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      supportedAlgorithmIDs: [algorithm],
    });
    assert.ok(registration.verified && registration.registrationInfo);

    const asserted = authenticator.assert({ challenge: "c2lnbi1pbg", rpId: RP_ID });
    assert.equal(asserted.response.userHandle, USER_ID);
    // SAFETY: The authenticator returns the JSON shape of a WebAuthn assertion.
    const signedIn = await verifyAuthenticationResponse({
      response: asserted as AuthenticationResponseJSON,
      expectedChallenge: "c2lnbi1pbg",
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      credential: registration.registrationInfo.credential,
    });
    assert.ok(signedIn.verified);
    assert.equal(signedIn.authenticationInfo.newCounter, 1);
  });
}

void test("evaluates PRF the same way for the same passkey and input only", () => {
  const authenticator = createAuthenticator(ORIGIN, [KEY_TYPES["ML-DSA-65"]], { prf: true });
  const other = createAuthenticator(ORIGIN, [KEY_TYPES["ML-DSA-65"]], { prf: true });
  const registration = {
    challenge: "AA",
    rp: { id: RP_ID },
    pubKeyCredParams: ALL,
    extensions: { prf: {} },
  };
  assert.deepEqual(authenticator.register(registration).clientExtensionResults, {
    prf: { enabled: true },
  });
  other.register(registration);
  const evaluate = (device: typeof authenticator, first: string | Uint8Array) =>
    prfResult(
      device.assert({ challenge: "AA", rpId: RP_ID, extensions: { prf: { eval: { first } } } })
        .clientExtensionResults,
    );

  const salt = new Uint8Array(32).fill(7);
  const result = evaluate(authenticator, salt);
  assert.equal(result?.length, 32);
  assert.deepEqual(evaluate(authenticator, Buffer.from(salt).toString("base64url")), result);
  assert.notDeepEqual(evaluate(authenticator, new Uint8Array(32).fill(8)), result);
  assert.notDeepEqual(evaluate(other, salt), result);
});

void test("gives no PRF result without PRF support", () => {
  const authenticator = createAuthenticator(ORIGIN, [KEY_TYPES["P-256"]]);
  const created = authenticator.register({
    challenge: "AA",
    rp: { id: RP_ID },
    pubKeyCredParams: ALL,
    extensions: { prf: {}, credProps: true },
  });
  assert.deepEqual(created.clientExtensionResults, { credProps: { rk: true } });
  const asserted = authenticator.assert({
    challenge: "AA",
    rpId: RP_ID,
    extensions: { prf: { eval: { first: new Uint8Array(32) } } },
  });
  assert.deepEqual(asserted.clientExtensionResults, {});
  assert.equal("userHandle" in asserted.response, false);
});
