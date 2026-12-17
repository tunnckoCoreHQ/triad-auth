import { DISCLOSURE_SCOPES } from "../better-auth/disclosures";
import { isAccountPermission } from "./account-permissions";

export interface InspectedOAuthQuery {
  clientId: string;
  oauthQuery: string;
  resources: string[];
  scopes: string[];
}

function absoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function inspectOAuthQuery(search: string): InspectedOAuthQuery {
  const oauthQuery = search.startsWith("?") ? search.slice(1) : search;
  const query = new URLSearchParams(oauthQuery);
  const clientIds = query.getAll("client_id");
  const scopeValues = query.getAll("scope");
  const resources = query.getAll("resource");
  const validResources = resources.length > 0 && resources.every(absoluteHttpUrl);
  let scopes: string[] = [];
  if (scopeValues.length === 1) {
    scopes = scopeValues[0].split(" ");
    const claims = scopes.filter((scope) => !isAccountPermission(scope));
    const canonical = DISCLOSURE_SCOPES.filter((scope) => claims.includes(scope));
    if (
      (claims.length > 0 && !claims.includes("openid")) ||
      new Set(scopes).size !== scopes.length ||
      claims.join(" ") !== canonical.join(" ")
    ) {
      throw new Error("The authorization request contains unsupported scopes.");
    }
  }

  if (
    !oauthQuery ||
    clientIds.length !== 1 ||
    !clientIds[0] ||
    scopeValues.length !== 1 ||
    scopes.join(" ") !== scopeValues[0] ||
    !validResources
  ) {
    throw new Error("The authorization request is invalid or unsupported.");
  }

  return {
    clientId: clientIds[0],
    oauthQuery,
    resources,
    scopes,
  };
}
