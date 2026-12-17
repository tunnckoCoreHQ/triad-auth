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
export function sessionName({ device }: { device: string | null }): string {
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

async function setActive({ token }: DeviceSession) {
  await issuer("/api/auth/multi-session/set-active", "Could not switch to this account.", {
    sessionToken: token,
  });
}

// Turns the Triad session of an account into a token for this tab, without leaving the page.
// An account that has not approved Accounts yet has to see the returned consent screen first.
async function openAccount(session: DeviceSession) {
  const failure = "Could not open this account.";
  await setActive(session);

  const { url, transaction } = await startAuthorization("select_account");
  const chooser = destination(await issuer(url.slice(origin.length), failure), failure);
  const chosen = await issuer("/api/auth/oauth2/continue", failure, {
    selected: true,
    oauth_query: new URL(chooser).search.slice(1),
  });
  const next = new URL(destination(chosen, failure));
  if (isCallback(next)) {
    await redeem(next.searchParams, transaction);
    return undefined;
  }

  return { url: next.href, transaction };
}

export async function switchAccount(session: DeviceSession) {
  if (reuseToken(session.accountSub)) {
    await setActive(session);
    return;
  }

  const consent = await openAccount(session);
  if (consent) {
    continueElsewhere(consent.url, consent.transaction, location.pathname);
  }
}

// A browser that is signed in to Triad opens Accounts in a new tab without a second sign-in.
export async function openActiveAccount(): Promise<boolean> {
  const session = await activeSession();

  return session !== undefined && (await openAccount(session)) === undefined;
}

async function renew(): Promise<boolean> {
  const { sessions } = await loadSessions();
  const account = tokenAccount();
  const session = sessions?.find(({ accountSub }) => accountSub === account);

  return session !== undefined && (await openAccount(session)) === undefined;
}

let renewal: Promise<boolean> | undefined;

// Gets a new token while the Triad session lasts. Requests that fail together share one renewal.
export function renewAccess(): Promise<boolean> {
  renewal ??= renew().finally(() => {
    renewal = undefined;
  });

  return renewal;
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
