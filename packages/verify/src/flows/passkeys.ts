import { createHash } from "node:crypto";

import { type Authenticator, createAuthenticator, type KeyType } from "authenticator";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { isAddress, isHex, verifyMessage } from "viem";
import { passkeyPrfResult, signWithPrfWallet, walletPrfExtension } from "wallets/prf";

import {
  type Account,
  api,
  apiJson,
  deleteAccount,
  openAccounts,
  signInWithPasskey,
  signUpWithPasskey,
} from "../accounts.ts";
import { check, type Client, type Flow, registerClient } from "../harness.ts";
import { field, json, type Stage, text, type Trace } from "../http.ts";

const callback = "https://example.com/callback";
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// The algorithm name that the account API lists for each key type.
const LISTED = {
  "P-256": "ES256",
  "ML-DSA-44": "ML-DSA-44",
  "ML-DSA-65": "ML-DSA-65",
  "ML-DSA-87": "ML-DSA-87",
};

// One third-party app asks every wallet for a signature.
const apps = new Map<string, Promise<Client>>();
export function walletApp(stage: Stage, trace: Trace): Promise<Client> {
  let app = apps.get(stage.issuer);
  if (!app) {
    app = registerClient(stage, trace, { client_name: "Field Notes", redirect_uris: [callback] });
    apps.set(stage.issuer, app);
  }

  return app;
}

type Passkey = { id: string; algorithm: string; role: string; walletCapable: boolean };

async function passkeys(account: Account): Promise<Passkey[]> {
  const listed = field(await apiJson(account, "GET", "/passkeys"), "passkeys");
  check(Array.isArray(listed), `passkeys: ${JSON.stringify(listed)}`);

  return listed.map((passkey) => ({
    id: text(passkey, "id"),
    algorithm: text(passkey, "algorithm"),
    role: text(passkey, "role"),
    walletCapable: field(passkey, "walletCapable") === true,
  }));
}

// A passkey of `keyType` signs up and in. With PRF it turns on a wallet and signs for an app;
// without PRF it gets no wallet.
export function passkeyFlow(keyType: KeyType, prf: boolean) {
  return async (flow: Flow) => {
    const { stage } = flow;
    const device = createAuthenticator(stage.accounts, [-7, -48, -49, -50], { prf });
    const browser = flow.browser();
    const name = `gate-${keyType.toLowerCase().replace("ml-dsa-", "mldsa")}-${prf ? "prf" : "plain"}`;

    const account = await flow.step(`a ${keyType} passkey signs up`, async () =>
      flow.keep(await signUpWithPasskey(browser, device, name, keyType)),
    );
    await flow.step("the Accounts app gets a token after Consent", async () => {
      await openAccounts(account);
    });
    const passkey = await flow.step(
      `the account lists one ${keyType} Identity Passkey`,
      async () => {
        const listed = await passkeys(account);
        const [found] = listed;
        check(
          listed.length === 1 &&
            found?.algorithm === LISTED[keyType] &&
            found.role === "identity" &&
            !found.walletCapable,
          `passkeys: ${JSON.stringify(listed)}`,
        );

        return found;
      },
    );
    const other = flow.browser();
    await flow.step("the passkey signs in from another browser", async () => {
      const id = await signInWithPasskey(other, device);
      check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
    });

    if (prf) {
      await flow.step("the passkey gets Wallet Capability", async () => {
        await enableWallet(account, device, passkey.id);
        check((await passkeys(account))[0]?.walletCapable, "the passkey is not wallet capable");
      });
      await flow.step("a Client Application gets a Wallet Authorization Result that verifies", () =>
        authorizeWallet(account, device, passkey.id, flow.trace),
      );
    } else {
      await flow.step("the passkey without PRF gets no Wallet Capability", async () => {
        const capability = await apiJson(account, "POST", `/passkeys/${passkey.id}/wallet/options`);
        const assertion = device.assert({
          ...readOptions(capability),
          extensions: walletPrfExtension(text(capability, "prf_salt")),
        });
        check(!passkeyResult(assertion.clientExtensionResults), "the passkey gave a PRF result");
        const opened = await api(account)("POST", `/wallets/passkeys/${passkey.id}/options`);
        check(opened.status === 400, `opening its wallet: HTTP ${opened.status}`);
      });
    }

    await flow.step("the account deletes and both browsers are signed out", async () => {
      await deleteAccount(account);
      check((await other.session()) === undefined, "the other browser is still signed in");
    });
  };
}

function readOptions(value: Record<string, unknown>) {
  const options = field(value, "options");

  return { challenge: text(options, "challenge"), rpId: text(options, "rpId") };
}

function passkeyResult(results: unknown): Uint8Array<ArrayBuffer> | undefined {
  try {
    return passkeyPrfResult(results);
  } catch {
    return undefined;
  }
}

// Turns on the wallet of a passkey (apps/accounts/src/credentials.ts enablePasskeyWallet).
export async function enableWallet(account: Account, device: Authenticator, id: string) {
  const capability = await apiJson(account, "POST", `/passkeys/${id}/wallet/options`);
  const assertion = device.assert({
    ...readOptions(capability),
    extensions: walletPrfExtension(text(capability, "prf_salt")),
  });
  const wallet = await signWithPrfWallet(
    passkeyPrfResult(assertion.clientExtensionResults),
    "evm",
    Number(field(capability, "account_index")),
    text(capability, "signing_message"),
  );
  const response = await api(account)("POST", `/passkeys/${id}/wallet`, {
    request_id: text(capability, "request_id"),
    response: { ...assertion, clientExtensionResults: {} },
    address: wallet.address,
    signature: wallet.signature,
  });
  check(response.status === 204, `enable wallet: HTTP ${response.status} ${await response.text()}`);
}

// A second app asks for a wallet signature (apps/accounts/src/wallet-authorization.ts).
async function authorizeWallet(account: Account, device: Authenticator, id: string, trace: Trace) {
  const { browser } = account;
  const app = await walletApp(browser.stage, trace);
  const message = `Approve the Field Notes export ${id.slice(0, 8)}`;
  const request = {
    client_id: app.client_id,
    redirect_uri: callback,
    state: "wallet-state-1234",
    message,
    namespace: "client",
    wallet_profile: "evm",
  };
  const inspection = await browser.post("/api/wallet/inspect", request, "wallet inspection");
  const offered = field(inspection, "passkeys");
  check(
    Array.isArray(offered) && offered.some((passkey) => field(passkey, "id") === id),
    `the wallet request offers ${JSON.stringify(offered)}`,
  );
  const options = await browser.post(
    "/api/wallet/options",
    { ...request, credential_id: id },
    "wallet options",
  );
  const assertion = device.assert({
    ...readOptions(options),
    extensions: walletPrfExtension(text(options, "prf_salt")),
  });
  const wallet = await signWithPrfWallet(
    passkeyPrfResult(assertion.clientExtensionResults),
    "evm",
    0,
    text(options, "signing_message"),
  );
  const completed = await json(
    await browser.call("/api/wallet/complete", {
      json: {
        request_id: text(options, "request_id"),
        response: { ...assertion, clientExtensionResults: {} },
        address: wallet.address,
        signature: wallet.signature,
      },
    }),
    "wallet completion",
  );
  await checkWalletResult(browser.stage, app, new URL(text(completed, "redirect_uri")), message);
}

// Checks the wallet signature and the receipt that the issuer signed for it.
async function checkWalletResult(stage: Stage, app: Client, url: URL, message: string) {
  const values = new URLSearchParams(url.hash.slice(1));
  const value = (name: string) => {
    const found = values.get(name);
    check(found, `no ${name} in ${url.href.slice(0, 300)}`);

    return found;
  };
  check(value("state") === "wallet-state-1234", `state ${value("state")}`);
  const address = value("triad_address");
  const signature = value("triad_signature");
  const envelope = Buffer.from(value("triad_message"), "base64url").toString("utf-8");
  const signed: unknown = JSON.parse(envelope.split("\n")[1] ?? "null");
  const expected = { client_id: app.client_id, request_id: value("triad_request_id"), message };
  for (const [key, wanted] of Object.entries(expected)) {
    check(
      field(signed, key) === wanted,
      `the signed envelope has no ${key} ${wanted}: ${envelope}`,
    );
  }
  check(
    isAddress(address) &&
      isHex(signature) &&
      (await verifyMessage({ address, message: envelope, signature })),
    `the signature of ${address} does not verify`,
  );

  const keys = createRemoteJWKSet(new URL(`${stage.issuer}/api/auth/jwks`));
  const { payload } = await jwtVerify(value("triad_receipt"), keys, { audience: app.client_id });
  const receipt = payload.triad_wallet_authorization;
  const bound = {
    address,
    request_id: value("triad_request_id"),
    signing_envelope_sha256: sha256(envelope),
    wallet_signature_sha256: sha256(signature),
  };
  for (const [key, wanted] of Object.entries(bound)) {
    check(
      field(receipt, key) === wanted,
      `the receipt does not bind ${key}: ${JSON.stringify(payload)}`,
    );
  }
}
