import { isAuthenticationProvider, IDENTITY_SOURCE_NAMES } from "identity/sources";

import {
  continueElsewhere,
  isCallback,
  leave,
  origin,
  redeem,
  reuseToken,
  startAuthorization,
  tokenAccount,
  type Session,
} from "./auth";
import { destination, isRecord, issuer } from "./issuer";

export type DeviceSession = {
  token: string;
  accountSub: string;
  provider: string;
  // The email, handle, address or key that the person knows the account by.
  label?: string;
};

export function sourceName(provider: string): string {
  return isAuthenticationProvider(provider) ? IDENTITY_SOURCE_NAMES[provider] : provider;
}

// A sign-in without a browser has no device name.
export function sessionName({ device }: Session): string {
  return device ?? "Unknown device";
}

export async function loadSessions() {
  const session = await issuer("/api/auth/get-session", "Could not load your session.");
  const activeAccountSub =
    isRecord(session) && isRecord(session.user) && typeof session.user.id === "string"
      ? session.user.id
      : undefined;

  let sessions: DeviceSession[] | undefined;
  try {
    const list = await issuer(
      "/api/auth/multi-session/list-device-sessions",
      "Could not load signed-in accounts.",
    );
    sessions = Array.isArray(list) ? list.flatMap(deviceSession) : undefined;
  } catch {
    sessions = undefined;
  }

  return { activeAccountSub, sessions };
}

function deviceSession(item: unknown): DeviceSession[] {
  if (
    !isRecord(item) ||
    !isRecord(item.session) ||
    !isRecord(item.user) ||
    typeof item.session.token !== "string" ||
    typeof item.user.id !== "string" ||
    typeof item.user.provider !== "string"
  ) {
    return [];
  }

  return [
    {
      token: item.session.token,
      accountSub: item.user.id,
      provider: item.user.provider,
      label: typeof item.user.label === "string" ? item.user.label : undefined,
    },
  ];
}

export async function activeSession(): Promise<DeviceSession | undefined> {
  const { activeAccountSub, sessions } = await loadSessions();

  return sessions?.find((session) => session.accountSub === activeAccountSub);
}

// Gives this tab access to another account of this browser. The page stays, unless that account has
// not approved Accounts yet and the person has to do that first.
export async function switchAccount({ accountSub, token }: DeviceSession) {
  const failure = "Could not switch to this account.";
  await issuer("/api/auth/multi-session/set-active", failure, { sessionToken: token });
  if (reuseToken(accountSub)) {
    return;
  }

  const { url, transaction } = await startAuthorization("select_account");
  const chooser = destination(await issuer(url.slice(origin.length), failure), failure);
  const chosen = await issuer("/api/auth/oauth2/continue", failure, {
    selected: true,
    oauth_query: new URL(chooser).search.slice(1),
  });
  const next = new URL(destination(chosen, failure));
  if (isCallback(next)) {
    await redeem(next.searchParams, transaction);
    return;
  }

  continueElsewhere(next.href, transaction, location.pathname);
}

// Ends the Triad session of this account in this browser. Other accounts stay signed in.
export async function signOut() {
  const { activeAccountSub, sessions } = await loadSessions();
  if (!sessions) {
    throw new Error("Could not sign out. Try again.");
  }

  const account = tokenAccount();
  const session = sessions.find(({ accountSub }) => accountSub === account);
  if (session) {
    const body = { sessionToken: session.token };
    if (!activeAccountSub) {
      await issuer("/api/auth/multi-session/set-active", "Could not sign out. Try again.", body);
    }
    await issuer("/api/auth/multi-session/revoke", "Could not sign out. Try again.", body);
  }

  leave();
}

// The session of this account is gone. Listing the sessions drops its cookie from this browser.
export async function forgetAccount() {
  await loadSessions().catch(() => undefined);

  leave();
}
