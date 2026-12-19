import { startAuthentication } from "@simplewebauthn/browser";
import { signWalletMessage } from "wallets/injected";
import { passkeyPrfResult, signWithPrfWallet, walletPrfExtension } from "wallets/prf";
import type { WalletFamily } from "wallets/profiles";

import { account } from "./account";
import { createPasskey } from "./passkey-keys";
import { passkeyCancelled } from "./utils";

export async function attachPasskey(name: string, keyType: string) {
  const { options, state } = await account("/passkeys/options", "POST", { name }).then((response) =>
    response.json(),
  );
  const response = await createPasskey(options, keyType);

  await account("/passkeys", "POST", { name, response, state });
}

export async function enablePasskeyWallet(id: string) {
  const path = `/passkeys/${encodeURIComponent(id)}/wallet`;
  const capability = await account(`${path}/options`, "POST").then((response) => response.json());
  const assertion = await startAuthentication({
    optionsJSON: { ...capability.options, extensions: walletPrfExtension(capability.prf_salt) },
  }).catch(passkeyCancelled);

  let prfRoot: Uint8Array<ArrayBuffer>;
  try {
    prfRoot = passkeyPrfResult(assertion.clientExtensionResults);
  } catch {
    throw new Error("This passkey cannot hold a wallet because it does not support PRF.");
  }
  const wallet = await signWithPrfWallet(
    prfRoot,
    capability.wallet_profile,
    capability.account_index,
    capability.signing_message,
  );

  // The PRF output is never sent, so the assertion goes out without extension results.
  const { clientExtensionResults: _prfOutput, ...assertionWithoutPrf } = assertion;
  await account(path, "POST", {
    request_id: capability.request_id,
    response: { ...assertionWithoutPrf, clientExtensionResults: {} },
    address: wallet.address,
    signature: wallet.signature,
  });
}

// The root of every wallet that the apps of this account share. It is never sent or stored.
export async function openPasskeyWallet(id: string): Promise<Uint8Array<ArrayBuffer>> {
  const { options, prf_salt: salt } = await account(
    `/wallets/passkeys/${encodeURIComponent(id)}/options`,
    "POST",
  ).then((response) => response.json());
  const assertion = await startAuthentication({
    optionsJSON: { ...options, extensions: walletPrfExtension(salt) },
  }).catch(passkeyCancelled);

  return passkeyPrfResult(assertion.clientExtensionResults);
}

export async function attachWallet(family: WalletFamily) {
  const { message, signature } = await signWalletMessage(family, async () => {
    const { nonce } = await account("/wallets/nonce", "POST").then((response) => response.json());
    return nonce;
  });

  await account("/wallets", "POST", { message, signature });
}

export async function shareWallet(app: string, address: string) {
  await account(`/wallets/shared/${encodeURIComponent(app)}`, "PUT", { address });
}
