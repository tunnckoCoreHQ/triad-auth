import type { WalletFamily } from "wallets/profiles";

import { accessToken, discovery, resource } from "./auth";
import { renewAccess } from "./device-sessions";

export type Session = {
  id: string;
  current: boolean;
  createdAt: string;
  expiresAt: string;
  device: string | null;
};
export type App = {
  id: string;
  name: string;
  // The ID of this account in that app. Every app gets another one.
  pairwiseSub: string;
  scopes: string[];
  approvedAt: string;
};
export type Identity = { account_sub: string; provider_sub: string };
export type Passkey = {
  id: string;
  name: string | null;
  algorithm: string;
  backedUp: boolean;
  createdAt: string;
  role: "identity" | "attached";
  walletCapable: boolean;
  removable: boolean;
};

// The names that people know. ML-DSA has no other name.
const KEY_TYPES: Record<string, string> = { ES256: "P-256", EdDSA: "Ed25519", RS256: "RSA" };

export function passkeyKeyType({ algorithm }: Passkey): string {
  return algorithm.startsWith("ML-DSA")
    ? `${algorithm}, post-quantum`
    : (KEY_TYPES[algorithm] ?? algorithm);
}

export function passkeyName({ name }: Passkey): string {
  return name?.trim() || "Unnamed passkey";
}

export type Wallet = { id: string; address: string; family: WalletFamily; removable: boolean };
export type SharedWallet = { app: string; name: string; address: string | null };
export type Account = {
  identity: Identity;
  sessions: Session[];
  apps: App[];
  passkeys: { passkeys: Passkey[]; attachable: boolean };
  wallets: { wallets: Wallet[]; attachable: boolean; shared: SharedWallet[] };
};

export class ReauthenticateError extends Error {
  override name = "ReauthenticateError";
}

async function send(url: string, method: string, body: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken()}` };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, {
    method,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.ok) {
    return { response };
  }

  const { error } = await response.json().catch(() => ({}));

  return { status: response.status, error };
}

async function request(url: string, method = "GET", body?: unknown): Promise<Response> {
  let result = await send(url, method, body);
  // A token lives for 5 minutes, the sign-in behind it for days. The person never sees the difference.
  if (result.status === 401 && result.error === "invalid_token" && (await renewAccess())) {
    result = await send(url, method, body);
  }
  if (result.response) {
    return result.response;
  }

  if (result.error === "insufficient_user_authentication") {
    throw new ReauthenticateError(
      "This change needs a recent sign-in. Sign in again, then finish it within 5 minutes.",
    );
  }
  if (result.status === 401) {
    throw new ReauthenticateError("This account was signed out. Sign in again to continue.");
  }
  if (result.status === 403) {
    throw new ReauthenticateError(
      "Accounts needs a permission you have not approved. Sign in again to approve it.",
    );
  }
  throw new Error("Triad could not complete the request. Try again.");
}

export function account(path: string, method?: string, body?: unknown) {
  return request(resource + path, method, body);
}

function currentFirst(sessions: Session[]): Session[] {
  return sessions.toSorted(
    (a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt),
  );
}

export async function loadAccount(): Promise<Account> {
  const config = await discovery();
  const [identity, { sessions }, { apps }, passkeys, wallets] = await Promise.all([
    request(config.userinfo).then((response) => response.json()),
    account("/sessions").then((response) => response.json()),
    account("/apps").then((response) => response.json()),
    account("/passkeys").then((response) => response.json()),
    account("/wallets").then((response) => response.json()),
  ]);

  return { identity, sessions: currentFirst(sessions), apps, passkeys, wallets };
}

export async function remove(kind: "sessions" | "apps" | "passkeys" | "wallets", id: string) {
  await account(`/${kind}/${encodeURIComponent(id)}`, "DELETE");
}

export async function endOtherSessions() {
  await account("/sessions", "DELETE");
}

export async function disablePasskeyWallet(id: string) {
  await account(`/passkeys/${encodeURIComponent(id)}/wallet`, "DELETE");
}

export async function deleteAccount() {
  await account("", "DELETE");
}
