import type { WalletProfileId } from "./profiles.ts";
import { signPrfWallet } from "./signatures.ts";
import { base64UrlDecode } from "./utils.ts";

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255;

// The standard returns an ArrayBuffer or a view of one. The 1Password extension returns a plain array.
function resultBytes(value: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return Uint8Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }

  return Array.isArray(value) && value.every(isByte) ? Uint8Array.from(value) : undefined;
}

export function passkeyPrfResult(extensionResults: unknown): Uint8Array<ArrayBuffer> {
  const prf =
    typeof extensionResults === "object" && extensionResults !== null
      ? Reflect.get(extensionResults, "prf")
      : undefined;
  const results = typeof prf === "object" && prf !== null ? Reflect.get(prf, "results") : undefined;
  const first =
    typeof results === "object" && results !== null ? Reflect.get(results, "first") : undefined;
  const bytes = resultBytes(first);
  if (bytes?.length !== 32) {
    throw new Error("This passkey did not produce the required PRF result");
  }

  return bytes;
}

export function walletPrfExtension(salt: string): AuthenticationExtensionsClientInputs {
  const bytes = base64UrlDecode(salt);
  if (bytes.length !== 32) {
    throw new Error("Triad returned an invalid PRF salt");
  }

  return { prf: { eval: { first: bytes } } };
}

// Signing goes through the same derivation, so this address is always the one that an app gets.
export async function prfWalletAddress(
  prfRoot: Uint8Array<ArrayBuffer>,
  walletProfile: WalletProfileId,
  accountIndex: number,
): Promise<string> {
  const { address } = await signPrfWallet(
    Uint8Array.from(prfRoot),
    walletProfile,
    accountIndex,
    "",
  );

  return address;
}

export function signWithPrfWallet(
  prfRoot: Uint8Array<ArrayBuffer>,
  walletProfile: WalletProfileId,
  accountIndex: number,
  message: string,
) {
  return signPrfWallet(prfRoot, walletProfile, accountIndex, message);
}
