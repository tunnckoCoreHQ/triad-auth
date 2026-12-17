import { toHex } from "viem";
import { WALLET_FAMILIES } from "wallets/profiles";

export const SOCIAL_PROVIDERS = ["google", "github", "twitter", "agentid"] as const;

export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export const WALLET_PROVIDERS = WALLET_FAMILIES;

export type WalletProvider = (typeof WALLET_PROVIDERS)[number];
const AUTHENTICATION_PROVIDERS = [
  ...SOCIAL_PROVIDERS,
  ...WALLET_PROVIDERS,
  "passkey",
  "key",
] as const;
export type AuthenticationProvider = (typeof AUTHENTICATION_PROVIDERS)[number];

export function isAuthenticationProvider(value: unknown): value is AuthenticationProvider {
  return AUTHENTICATION_PROVIDERS.some((provider) => provider === value);
}

export function isWalletProvider(value: unknown): value is WalletProvider {
  return WALLET_PROVIDERS.some((provider) => provider === value);
}

export function isSocialProvider(value: unknown): value is SocialProvider {
  return SOCIAL_PROVIDERS.some((provider) => provider === value);
}

// Social Provider and Passkey accounts may attach passkeys and wallets (ADR 0006, ADR 0009).
export function canAttachCredentials(provider: unknown): boolean {
  return provider === "passkey" || isSocialProvider(provider);
}

const encoder = new TextEncoder();

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));

  return toHex(new Uint8Array(digest)).slice(2);
}

export async function passkeyUpstreamId(publicKey: Uint8Array): Promise<string> {
  if (publicKey.length === 0) {
    throw new Error("Passkey must contain a canonical COSE public key");
  }

  return sha256Hex(publicKey);
}

async function hmacSha256(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(value));

  return toHex(new Uint8Array(digest)).slice(2);
}

export async function providerSubject(
  secret: string,
  provider: AuthenticationProvider,
  upstreamId: string,
): Promise<string> {
  const digest = await hmacSha256(secret, `provider-sub\0${provider}:${upstreamId}`);

  return `pid_${provider}_${digest}`;
}

export async function accountSubject(
  secret: string,
  provider: AuthenticationProvider,
  upstreamId: string,
): Promise<string> {
  const digest = await hmacSha256(secret, `account-sub\0${provider}:${upstreamId}`);

  return `acc_${digest}`;
}

export async function pairwiseSubject(
  secret: string,
  accountSub: string,
  clientId: string,
): Promise<string> {
  const digest = await hmacSha256(secret, `pairwise-sub\0${accountSub}\0${clientId}`);

  return `pws_${digest}`;
}
