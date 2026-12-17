import { init } from "@paralleldrive/cuid2";
import { canonicalPasskeyUsername, normalizePasskeyUsername } from "identity/passkey-username";

export * from "identity/passkey-username";

export interface PasskeyUsernameGeneratorOptions {
  random?: () => number;
}

export function createPasskeyUsernameGenerator(
  options: PasskeyUsernameGeneratorOptions = {},
): (username: string) => string {
  const createSuffix = init({
    length: 6,
    ...(options.random ? { random: options.random } : {}),
  });

  return (username) => `${normalizePasskeyUsername(username)}_${createSuffix()}`;
}

export function passkeyDisplayName(username: string, createdAt = new Date()): string {
  const canonicalUsername = canonicalPasskeyUsername(username);
  const timestamp = createdAt.toISOString();

  return `${canonicalUsername} · ${timestamp.slice(0, 10)} ${timestamp.slice(11, 16)} UTC`;
}
