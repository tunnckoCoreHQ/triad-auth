import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf-8");
}

const consent = source("../../src/pages/consent.astro");
const account = source("../../src/pages/sign-in.astro");
const injectedWallets = source("../../../../packages/wallets/src/injected.ts");
const walletAuthorization = source("../../src/pages/wallet/authorize.astro");
const prfWallet = source("../../../../packages/wallets/src/prf.ts");
const walletSignatures = source("../../../../packages/wallets/src/signatures.ts");
const walletBroker = source("../../src/better-auth/wallet/index.ts");
const landing = source("../../src/pages/index.astro");
const disclosures = source("../../src/scripts/disclosure-controls.ts");
const staticHeaders = source("../../public/_headers");

describe("preserved Better Auth UI wiring", () => {
  it("keeps PRF wallet roots in the browser and returns only verified signatures", () => {
    expect(walletAuthorization).toContain("/api/wallet/inspect");
    expect(walletAuthorization).toContain("/api/wallet/options");
    expect(walletAuthorization).toContain("/api/wallet/complete");
    expect(walletAuthorization).toContain("clientExtensionResults: {}");
    expect(walletAuthorization).toContain("signWithPrfWallet");
    expect(walletSignatures).toContain("prfRoot.fill(0)");
    expect(prfWallet).toContain("signPrfWallet");
  });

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

  it("posts the exact inspected signed query to Better Auth consent", () => {
    expect(consent).toContain("inspectOAuthQuery(location.search)");
    expect(consent).toContain("/api/auth/oauth2/public-client");
    expect(consent).toContain("/api/auth/oauth2/consent");
    expect(consent).toContain('scope: inspected.scopes.join(" ")');
    expect(consent).toContain("oauth_query: inspected.oauthQuery");
    expect(consent).not.toContain("/api/consent/");
  });

  it("keeps the static consent document compatible with cross-origin popups", () => {
    expect(staticHeaders).toContain("/consent/*");
    expect(staticHeaders).toContain("Cross-Origin-Opener-Policy: unsafe-none");
  });

  it("renders mandatory identity and requested optional disclosures", () => {
    expect(disclosures).toContain("identityDisclosures");
    expect(disclosures).toContain("profileDisclosures");
    expect(disclosures).toContain("EMAIL + VERIFICATION STATUS");
    expect(disclosures).toContain("preferred_username");
    expect(disclosures).toContain("picture");
    expect(disclosures).toContain('scopes.filter((value) => value !== "openid")');
    expect(disclosures).not.toContain('document.createElement("input")');
  });

  it("sends only the SIWX message and signature", () => {
    expect(account).toContain("JSON.stringify({ message, signature })");
    expect(injectedWallets).not.toContain("walletAddress: address");
  });

  it("keeps several signed-in accounts and lets an authorization choose one", () => {
    expect(account).toContain("/api/auth/multi-session/list-device-sessions");
    expect(account).toContain("/api/auth/multi-session/set-active");
    expect(account).toContain("/api/auth/oauth2/continue");
    expect(account).toContain("selected: true");
  });

  it("links directly to Accounts without checking the visitor session", () => {
    expect(landing).toContain("href={accountsOrigin}");
    expect(landing).not.toContain("get-session");
    expect(account).toContain("/api/auth/sign-in/social");
    expect(account).toContain("/api/auth/passkey/verify-authentication");
    expect(account).toContain("/api/auth/passkey/verify-registration");
    expect(account).not.toContain("/api/auth/delete-user");
  });
});
