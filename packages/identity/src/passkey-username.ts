import { base64UrlEncode } from "wallets/utils";

// Browsers compile an input's pattern with the v flag, which requires a literal hyphen in a class to be escaped.
export const PASSKEY_USERNAME_PATTERN = String.raw`[A-Za-z0-9][A-Za-z0-9\-]{2,23}`;

const username = new RegExp(`^(?:${PASSKEY_USERNAME_PATTERN})$`, "v");
const canonicalUsername = /^[a-z0-9][a-z0-9-]{2,23}_[a-z][a-z0-9]{5}$/;

export function normalizePasskeyUsername(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("Passkey username is required");
  }

  const normalized = value.trim().toLowerCase();
  if (!username.test(normalized)) {
    throw new Error("Passkey username must use 3 to 24 letters, numbers, or hyphens");
  }

  return normalized;
}

export function canonicalPasskeyUsername(value: unknown): string {
  if (typeof value !== "string" || !canonicalUsername.test(value)) {
    throw new Error("Canonical passkey username is invalid");
  }

  return value;
}

export async function passkeyAccountSubject(value: string): Promise<string> {
  const data = new TextEncoder().encode(canonicalPasskeyUsername(value));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");

  return `acc_${hex}`;
}

export function accountSubjectWebAuthnUserId(accountSub: string): string {
  if (!/^acc_[0-9a-f]{64}$/.test(accountSub)) {
    throw new Error("Triad account subject is invalid");
  }

  const hex = accountSub.slice("acc_".length);
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

  return base64UrlEncode(bytes);
}

export async function passkeyWebAuthnUserId(value: string): Promise<string> {
  return accountSubjectWebAuthnUserId(await passkeyAccountSubject(value));
}
