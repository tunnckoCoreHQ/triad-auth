import { describe, expect, it } from "vitest";

import { inspectOAuthQuery } from "../../src/scripts/oauth-query";

describe("issuer authorization requests", () => {
  it("preserves the exact signed query while inspecting canonical values", () => {
    const rawQuery =
      "?client_id=server-client&scope=openid%20email%20avatar&resource=https%3A%2F%2Fresource.example%2F&resource=https%3A%2F%2Fsecond.example%2F&exp=1&sig=signed";

    expect(inspectOAuthQuery(rawQuery)).toEqual({
      clientId: "server-client",
      oauthQuery: rawQuery.slice(1),
      resources: ["https://resource.example/", "https://second.example/"],
      scopes: ["openid", "email", "avatar"],
    });
  });

  it.each([
    "?scope=openid&sig=signed",
    "?client_id=client&scope=email&resource=https%3A%2F%2Fresource.example%2F&sig=signed",
    "?client_id=client&scope=openid%20profile&resource=https%3A%2F%2Fresource.example%2F&sig=signed",
    "?client_id=client&scope=openid&scope=openid&sig=signed",
    "?client_id=client&scope=openid&resource=relative&sig=signed",
  ])("rejects an invalid consent query: %s", (query) => {
    expect(() => inspectOAuthQuery(query)).toThrow("authorization request");
  });

  it("accepts permission-only requests without adding identity claims", () => {
    const request = inspectOAuthQuery(
      "?client_id=agent&scope=apps%3Aread&resource=https://issuer.example/api/account",
    );
    expect(request.scopes).toEqual(["apps:read"]);
  });

  it("preserves account permissions alongside optional claims", () => {
    const scopes = [
      "openid",
      "email",
      "sessions:read",
      "sessions:revoke",
      "apps:read",
      "apps:revoke",
      "account:delete",
    ];
    const query = new URLSearchParams({
      client_id: "accounts",
      scope: scopes.join(" "),
      resource: "https://issuer.example/api/account",
    });
    expect(inspectOAuthQuery(query.toString()).scopes).toEqual(scopes);
  });
});
