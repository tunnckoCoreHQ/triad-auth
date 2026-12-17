import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf-8");
}

const walletBroker = source("../../src/better-auth/wallet/index.ts");
const landing = source("../../src/pages/index.astro");

describe("preserved Better Auth UI wiring", () => {
  it("claims each one-time wallet challenge before cryptographic verification", () => {
    const claim = walletBroker.indexOf(".update(walletRequestTable)");
    const verification = walletBroker.indexOf("verifyStoredPasskeyAssertion", claim);

    expect(claim).toBeGreaterThan(-1);
    expect(verification).toBeGreaterThan(claim);
    expect(walletBroker).toContain(
      "Claim the challenge before expensive cryptographic work so every request has one attempt.",
    );
  });

  it("keeps the landing privacy promise and optional claim manifest", () => {
    expect(landing).toContain("ASK FOR LESS.<br />REVEAL LESS.");
    expect(landing).toContain(
      "A client chooses its request. Triad shows the complete list before approval, and shares nothing beyond",
    );
    expect(landing).toContain(
      "No raw provider ID, wallet, authenticated chain data, passkey credential, public key, email, handle,",
    );
    expect(landing).toContain("name, avatar, or provider access token.");
    expect(landing).toContain("OPTIONAL CLAIM SCOPES");
    expect(landing).toContain("email + email_verified");
    expect(landing).toContain("preferred_username");
    expect(landing).toContain("<dt>name</dt><dd>name</dd>");
    expect(landing).toContain("<dt>avatar</dt><dd>picture</dd>");
    expect(landing).toContain("<dt>wallet</dt><dd>wallet</dd>");
    expect(landing).toContain("<dt>cred</dt><dd>cred</dd>");
  });

  it("links directly to Accounts without checking the visitor session", () => {
    expect(landing).toContain("href={accountsOrigin}");
    expect(landing).not.toContain("get-session");
  });
});
