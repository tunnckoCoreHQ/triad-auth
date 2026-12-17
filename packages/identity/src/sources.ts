import { WALLET_FAMILIES } from "wallets/profiles";

export const SOCIAL_PROVIDERS = ["google", "github", "twitter", "agentid"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export const WALLET_PROVIDERS = WALLET_FAMILIES;
export type WalletProvider = (typeof WALLET_PROVIDERS)[number];

export const AUTHENTICATION_PROVIDERS = [
  ...SOCIAL_PROVIDERS,
  ...WALLET_PROVIDERS,
  "passkey",
  "key",
] as const;
export type AuthenticationProvider = (typeof AUTHENTICATION_PROVIDERS)[number];

export const IDENTITY_SOURCE_NAMES = {
  google: "Google",
  github: "GitHub",
  twitter: "Twitter",
  agentid: "AgentID",
  evm: "EVM",
  sol: "Solana",
  btc: "Bitcoin",
  passkey: "Passkey",
  key: "Key",
} as const satisfies Record<AuthenticationProvider, string>;

export function isAuthenticationProvider(value: unknown): value is AuthenticationProvider {
  return AUTHENTICATION_PROVIDERS.some((provider) => provider === value);
}

export function isWalletProvider(value: unknown): value is WalletProvider {
  return WALLET_PROVIDERS.some((provider) => provider === value);
}

export function isSocialProvider(value: unknown): value is SocialProvider {
  return SOCIAL_PROVIDERS.some((provider) => provider === value);
}
