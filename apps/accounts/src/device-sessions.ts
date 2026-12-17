import { isAuthenticationProvider, IDENTITY_SOURCE_NAMES } from "identity/sources";

import { isRecord, issuer } from "./issuer";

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
