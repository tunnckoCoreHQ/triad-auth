import { callbackCode, challenge, clientMetadata, randomValue, scope } from "./protocol";

export const origin = import.meta.env.VITE_AUTH_ORIGIN ?? "https://triad-auth.wgw.lol";
const issuer = `${origin}/api/auth`;
export const resource = `${origin}/api/account`;
const transactionKey = "triad.request";
const tokenKey = "triad.access";
const leftKey = "triad.left";

function endpoint(url: string) {
  if (new URL(url).origin !== origin) {
    throw new Error("Triad returned an unexpected endpoint.");
  }

  return url;
}

async function readConfiguration() {
  const response = await fetch(`${issuer}/.well-known/openid-configuration`, {
    credentials: "omit",
  });
  if (!response.ok) {
    throw new Error("Triad is unavailable. Try again.");
  }

  const config = await response.json();

  return {
    authorize: endpoint(config.authorization_endpoint),
    token: endpoint(config.token_endpoint),
    userinfo: endpoint(config.userinfo_endpoint),
    issuer: endpoint(config.issuer),
  };
}

let configuration: ReturnType<typeof readConfiguration> | undefined;

// The endpoints do not change while a page is open. A failed read is tried again.
export function discovery() {
  configuration ??= readConfiguration().catch((cause: unknown) => {
    configuration = undefined;
    throw cause;
  });

  return configuration;
}

export function clientId() {
  return import.meta.env.VITE_CLIENT_ID || clientMetadata(location.origin).client_id;
}

function client() {
  return {
    client_id: clientId(),
    redirect_uri: clientMetadata(location.origin).redirect_uris[0],
    resource,
  };
}

export function accessToken() {
  return sessionStorage.getItem(tokenKey);
}

// The person signed out in this tab, so it does not sign in by itself.
export function hasLeft() {
  return Boolean(sessionStorage.getItem(leftKey));
}

type Prompt = "login" | "select_account";
type Transaction = { state: string; verifier: string };

export async function startAuthorization(prompt?: Prompt) {
  const { authorize } = await discovery();
  const state = randomValue();
  const verifier = randomValue();
  const query = new URLSearchParams({
    ...client(),
    response_type: "code",
    scope,
    state,
    code_challenge: await challenge(verifier),
    code_challenge_method: "S256",
  });
  if (prompt) {
    query.set("prompt", prompt);
  }

  return { url: `${authorize}?${query}`, transaction: { state, verifier } };
}

// Leaves the page. The callback finds the transaction again.
export function continueElsewhere(url: string, transaction: Transaction, returnTo: string) {
  sessionStorage.setItem(transactionKey, JSON.stringify({ ...transaction, returnTo }));
  location.assign(url);
}

export async function signIn(prompt?: Prompt, returnTo = "/") {
  const { url, transaction } = await startAuthorization(prompt);
  continueElsewhere(url, transaction, returnTo);
}

export async function exchange() {
  const query = new URLSearchParams(location.search);
  history.replaceState(null, "", "/callback");
  const pending = sessionStorage.getItem(transactionKey);
  sessionStorage.removeItem(transactionKey);
  if (!pending) {
    throw new Error("Your sign-in request expired. Start again.");
  }

  const { returnTo, ...transaction } = JSON.parse(pending);
  await redeem(query, transaction);
  location.replace(returnTo);
}

export function isCallback(url: URL): boolean {
  return url.origin + url.pathname === client().redirect_uri;
}

export async function redeem(query: URLSearchParams, { state, verifier }: Transaction) {
  const config = await discovery();
  const code = callbackCode(query, state, config.issuer);
  const response = await fetch(config.token, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    body: new URLSearchParams({
      ...client(),
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== "string" || !result.access_token) {
    throw new Error("Triad could not complete sign-in. Start again.");
  }

  sessionStorage.removeItem(leftKey);
  sessionStorage.setItem(tokenKey, result.access_token);
  sessionStorage.setItem(
    accountKey(tokenClaims(result.access_token).account_sub),
    result.access_token,
  );
}

function accountKey(accountSub: string) {
  return `${tokenKey}.${accountSub}`;
}

function tokenClaims(token: string): { account_sub: string; exp: number } {
  const payload = token.split(".")[1] ?? "";

  return JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")));
}

// The account this tab has access to, also after the token expired.
export function tokenAccount(): string | undefined {
  const token = sessionStorage.getItem(tokenKey);

  return token ? tokenClaims(token).account_sub : undefined;
}

// Goes back to an account this tab had access to, while its token is still good for a while.
export function reuseToken(accountSub: string): boolean {
  const token = sessionStorage.getItem(accountKey(accountSub));
  if (!token || tokenClaims(token).exp * 1000 < Date.now() + 30_000) {
    return false;
  }

  sessionStorage.setItem(tokenKey, token);

  return true;
}

export function leave() {
  const accountSub = tokenAccount();
  if (accountSub) {
    sessionStorage.removeItem(accountKey(accountSub));
  }
  sessionStorage.removeItem(tokenKey);
  sessionStorage.setItem(leftKey, "true");
  location.replace("/");
}
