export const scope = [
  "openid",
  "sessions:read",
  "sessions:revoke",
  "apps:read",
  "apps:revoke",
  "passkeys:read",
  "passkeys:write",
  "wallets:read",
  "wallets:write",
  "account:delete",
].join(" ");

export function clientMetadata(origin: string) {
  return {
    client_id: `${origin}/client.json`,
    client_name: "Triad Accounts",
    client_uri: `${origin}/`,
    redirect_uris: [`${origin}/callback`],
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope,
  };
}

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function randomValue() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

export async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return encode(new Uint8Array(digest));
}

export function callbackCode(query: URLSearchParams, state: string, issuer: string) {
  if (
    !state ||
    query.get("state") !== state ||
    query.getAll("state").length !== 1 ||
    (query.has("iss") && query.get("iss") !== issuer)
  ) {
    throw new Error("This sign-in request could not be verified. Start again.");
  }
  const code = query.get("code");
  if (query.has("error") || !code || query.getAll("code").length !== 1) {
    throw new Error("Sign-in was cancelled or denied.");
  }
  return code;
}
