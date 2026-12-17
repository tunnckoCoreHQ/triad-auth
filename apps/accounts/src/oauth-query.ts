import { isAccountScope } from "identity/account-scopes";
import { DISCLOSURE_SCOPES } from "identity/disclosures";

export type OAuthRequest = {
  clientId: string;
  oauthQuery: string;
  resources: string[];
  scopes: string[];
};

function absoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

// The provider signs this query, so it goes back to the issuer unchanged.
export function inspectOAuthQuery(search: string): OAuthRequest {
  const oauthQuery = search.startsWith("?") ? search.slice(1) : search;
  const query = new URLSearchParams(oauthQuery);
  const clientIds = query.getAll("client_id");
  const scopeValues = query.getAll("scope");
  const resources = query.getAll("resource");
  if (
    !oauthQuery ||
    clientIds.length !== 1 ||
    !clientIds[0] ||
    scopeValues.length !== 1 ||
    resources.length === 0 ||
    !resources.every(absoluteHttpUrl)
  ) {
    throw new Error("The authorization request is invalid or unsupported.");
  }

  const scopes = (scopeValues[0] ?? "").split(" ");
  const claims = scopes.filter((scope) => !isAccountScope(scope));
  const canonical = DISCLOSURE_SCOPES.filter((scope) => claims.includes(scope));
  if (
    (claims.length > 0 && !claims.includes("openid")) ||
    new Set(scopes).size !== scopes.length ||
    claims.join(" ") !== canonical.join(" ")
  ) {
    throw new Error("The authorization request contains unsupported scopes.");
  }

  return { clientId: clientIds[0], oauthQuery, resources, scopes };
}
