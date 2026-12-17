import { startAuthentication } from "@simplewebauthn/browser";
import { passkeyPrfResult, signWithPrfWallet, walletPrfExtension } from "wallets/prf";
import { WALLET_PROFILE_IDS, type WalletProfileId } from "wallets/profiles";

import { isRecord, issuer } from "./issuer";
import { passkeyCancelled } from "./utils";

export type WalletPasskey = {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: number | string | null;
};

export type WalletInspection = {
  client: { id: string; name: string };
  request: {
    message: string;
    namespace: string;
    namespaceSubject: string;
    walletProfile: WalletProfileId;
    accountIndex: number;
    derivationPath: string;
    chainId?: number;
  };
  identitySource: string;
  cancelUri: string;
  passkeys: WalletPasskey[];
};

export function readWalletRequest(search: string): Record<string, unknown> {
  const query = new URLSearchParams(search);
  const accountIndex = query.get("account_index");
  const chainId = query.get("chain_id");

  return {
    client_id: query.get("client_id"),
    redirect_uri: query.get("redirect_uri"),
    state: query.get("state"),
    message: query.get("message"),
    namespace: query.get("namespace") ?? "client",
    wallet_profile: query.get("wallet_profile"),
    ...(accountIndex === null ? {} : { account_index: Number(accountIndex) }),
    ...(chainId === null ? {} : { chain_id: Number(chainId) }),
  };
}

function passkey(value: unknown): WalletPasskey {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.backed_up !== "boolean"
  ) {
    throw new Error("Triad returned an invalid wallet passkey.");
  }

  return {
    id: value.id,
    name: value.name,
    backedUp: value.backed_up,
    createdAt:
      typeof value.created_at === "number" || typeof value.created_at === "string"
        ? value.created_at
        : null,
  };
}

function inspection(value: unknown): WalletInspection {
  const invalid = new Error("Triad returned an invalid wallet request.");
  if (
    !isRecord(value) ||
    !isRecord(value.client) ||
    !isRecord(value.request) ||
    !Array.isArray(value.passkeys)
  ) {
    throw invalid;
  }

  const { client, request } = value;
  const walletProfile = WALLET_PROFILE_IDS.find((id) => id === request.wallet_profile);
  if (
    typeof client.id !== "string" ||
    typeof client.name !== "string" ||
    typeof request.message !== "string" ||
    typeof request.namespace !== "string" ||
    typeof request.namespace_subject !== "string" ||
    walletProfile === undefined ||
    typeof request.account_index !== "number" ||
    typeof request.derivation_path !== "string" ||
    typeof value.identity_source !== "string" ||
    typeof value.cancel_uri !== "string"
  ) {
    throw invalid;
  }

  return {
    client: { id: client.id, name: client.name },
    request: {
      message: request.message,
      namespace: request.namespace,
      namespaceSubject: request.namespace_subject,
      walletProfile,
      accountIndex: request.account_index,
      derivationPath: request.derivation_path,
      ...(typeof request.chain_id === "number" ? { chainId: request.chain_id } : {}),
    },
    identitySource: value.identity_source,
    cancelUri: value.cancel_uri,
    passkeys: value.passkeys.map(passkey),
  };
}

export async function inspectWalletRequest(body: Record<string, unknown>) {
  return inspection(
    await issuer("/api/wallet/inspect", "Triad could not inspect this wallet request.", body),
  );
}

export async function authorizeWallet(
  body: Record<string, unknown>,
  request: WalletInspection["request"],
  credentialId: string,
  onSigning: () => void,
) {
  const options = await issuer(
    "/api/wallet/options",
    "Triad could not issue the wallet challenge.",
    {
      ...body,
      credential_id: credentialId,
    },
  );
  if (
    !isRecord(options) ||
    typeof options.request_id !== "string" ||
    !isRecord(options.options) ||
    typeof options.options.challenge !== "string" ||
    typeof options.prf_salt !== "string" ||
    typeof options.signing_message !== "string"
  ) {
    throw new Error("Triad returned invalid wallet options.");
  }
  const assertion = await startAuthentication({
    optionsJSON: {
      ...options.options,
      challenge: options.options.challenge,
      extensions: walletPrfExtension(options.prf_salt),
    },
  }).catch(passkeyCancelled);

  onSigning();
  const wallet = await signWithPrfWallet(
    passkeyPrfResult(assertion.clientExtensionResults),
    request.walletProfile,
    request.accountIndex,
    options.signing_message,
  );

  // The PRF output stays in this browser, so the assertion goes out without extension results.
  const { clientExtensionResults: _prfOutput, ...assertionWithoutPrf } = assertion;
  const completed = await issuer("/api/wallet/complete", "Triad rejected the wallet signature.", {
    request_id: options.request_id,
    response: { ...assertionWithoutPrf, clientExtensionResults: {} },
    address: wallet.address,
    signature: wallet.signature,
  });
  if (!isRecord(completed) || typeof completed.redirect_uri !== "string") {
    throw new Error("Triad did not return the registered application redirect.");
  }

  location.assign(completed.redirect_uri);
}
