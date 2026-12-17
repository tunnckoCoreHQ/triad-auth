import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { isAccountScope } from "identity/account-scopes";
import { providerSupportsDisclosureScope } from "identity/disclosures";
import { passkeyWebAuthnUserId } from "identity/passkey-username";
import { isAuthenticationProvider, type SocialProvider } from "identity/sources";
import { signWalletMessage } from "wallets/injected";
import { WALLET_FAMILIES, type WalletFamily } from "wallets/profiles";

import { origin } from "./auth";
import { destination, isRecord, issuer } from "./issuer";
import { inspectOAuthQuery, type OAuthRequest } from "./oauth-query";
import { passkeyCancelled } from "./utils";

export type SignInRequest = {
  oauth?: OAuthRequest;
  returnTo?: string;
  fresh: boolean;
  only?: WalletFamily | "passkey";
  scopes: string[];
};

export type DeviceSession = { token: string; accountSub: string; provider: string };

// A wallet request sends people here to sign in and resumes on the same page.
function returnDestination(query: URLSearchParams): string | undefined {
  const values = query.getAll("return_to");
  if (values.length !== 1) {
    return undefined;
  }

  try {
    const target = new URL(values[0] ?? "", location.origin);
    if (target.origin !== location.origin || target.pathname !== "/wallet/authorize") {
      return undefined;
    }

    return `${target.pathname}${target.search}`;
  } catch {
    return undefined;
  }
}

export function readSignInRequest(): SignInRequest {
  const query = new URLSearchParams(location.search);
  const returnTo = returnDestination(query);
  const oauth = returnTo ? undefined : inspectOAuthQuery(location.search);
  const prompts = query.get("prompt")?.split(" ") ?? [];
  const hint = new URLSearchParams(location.hash.slice(1)).get("provider");

  return {
    oauth,
    returnTo,
    fresh: prompts.includes("login") || prompts.includes("create"),
    only: hint === "passkey" ? hint : WALLET_FAMILIES.find((family) => family === hint),
    scopes: oauth?.scopes ?? ["openid"],
  };
}

export function supports(request: SignInRequest, provider: string): boolean {
  if (request.only && provider !== request.only) {
    return false;
  }

  return (
    isAuthenticationProvider(provider) &&
    request.scopes.every(
      (scope) => isAccountScope(scope) || providerSupportsDisclosureScope(provider, scope),
    )
  );
}

function resume(request: SignInRequest) {
  if (request.returnTo) {
    location.assign(request.returnTo);
    return;
  }

  location.assign(
    request.oauth ? `${origin}/api/auth/oauth2/authorize?${request.oauth.oauthQuery}` : "/",
  );
}

function finish(request: SignInRequest, url: string | undefined) {
  if (url) {
    location.assign(url);
    return;
  }

  resume(request);
}

function authorization(request: SignInRequest) {
  return request.oauth ? { oauth_query: request.oauth.oauthQuery } : {};
}

function optionalDestination(value: unknown): string | undefined {
  return isRecord(value) && typeof value.url === "string" && value.url ? value.url : undefined;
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

  return [{ token: item.session.token, accountSub: item.user.id, provider: item.user.provider }];
}

export async function continueAs(request: SignInRequest, session: DeviceSession) {
  // A failed earlier attempt may have switched accounts already, so the chosen one is set every time.
  await issuer("/api/auth/multi-session/set-active", "Could not switch to this account.", {
    sessionToken: session.token,
  });
  if (!request.oauth) {
    resume(request);
    return;
  }

  const result = await issuer(
    "/api/auth/oauth2/continue",
    "Triad could not continue the authorization.",
    { selected: true, ...authorization(request) },
  );
  location.assign(destination(result, "Triad did not return a destination."));
}

export async function signInWithProvider(request: SignInRequest, provider: SocialProvider) {
  const target = request.oauth
    ? authorization(request)
    : { callbackURL: new URL(request.returnTo ?? "/", location.origin).href };
  const result = await issuer("/api/auth/sign-in/social", "Provider sign-in could not start.", {
    provider,
    ...target,
  });

  location.assign(destination(result, "Provider sign-in did not return a destination."));
}

async function walletNonce(): Promise<string> {
  const result = await issuer(
    "/api/auth/siwx/nonce",
    "Triad could not issue a wallet challenge.",
    {},
  );
  const nonce = isRecord(result) ? result.nonce : undefined;
  if (typeof nonce !== "string" || !/^[A-Za-z0-9]{8,}$/.test(nonce)) {
    throw new Error("Triad returned an invalid wallet challenge.");
  }

  return nonce;
}

export async function signInWithWallet(
  request: SignInRequest,
  family: WalletFamily,
  onSign: () => void,
) {
  const signed = await signWalletMessage(family, walletNonce, onSign);
  await issuer("/api/auth/siwx/verify", "Triad rejected the wallet signature.", signed);

  resume(request);
}

export async function signInWithPasskey(request: SignInRequest) {
  const options = await issuer(
    "/api/auth/passkey/generate-authenticate-options",
    "Triad could not issue a passkey challenge.",
  );
  if (!isRecord(options) || typeof options.challenge !== "string") {
    throw new Error("Triad returned invalid passkey options.");
  }
  const response = await startAuthentication({
    optionsJSON: { ...options, challenge: options.challenge },
  }).catch(passkeyCancelled);

  const result = await issuer(
    "/api/auth/passkey/verify-authentication",
    "Triad rejected the passkey.",
    { response: { ...response, clientExtensionResults: {} }, ...authorization(request) },
  );
  finish(request, optionalDestination(result));
}

export async function registerPasskey(request: SignInRequest, username: string) {
  const options = await issuer(
    `/api/auth/passkey/generate-register-options?${new URLSearchParams({ context: username })}`,
    "Triad could not issue a passkey registration challenge.",
  );
  if (
    !isRecord(options) ||
    typeof options.challenge !== "string" ||
    !isRecord(options.rp) ||
    typeof options.rp.name !== "string" ||
    !isRecord(options.user) ||
    typeof options.user.name !== "string" ||
    typeof options.user.displayName !== "string" ||
    !Array.isArray(options.pubKeyCredParams)
  ) {
    throw new Error("Triad returned invalid passkey registration options.");
  }
  const response = await startRegistration({
    optionsJSON: {
      ...options,
      challenge: options.challenge,
      rp: { ...options.rp, name: options.rp.name },
      user: {
        name: options.user.name,
        displayName: options.user.displayName,
        id: await passkeyWebAuthnUserId(options.user.name),
      },
      pubKeyCredParams: options.pubKeyCredParams,
    },
  }).catch(passkeyCancelled);

  const result = await issuer(
    "/api/auth/passkey/verify-registration",
    "Triad rejected the passkey registration.",
    { response, createSession: true, ...authorization(request) },
  );
  finish(request, optionalDestination(result));
}
