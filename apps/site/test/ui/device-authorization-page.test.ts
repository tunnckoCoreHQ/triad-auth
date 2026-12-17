import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../../src/pages/device/verify.astro", import.meta.url), "utf-8");

describe("OAuth device approval", () => {
  it("submits only the code to issuer consent", () => {
    expect(page).toContain('action="/api/auth/oauth2/authorize"');
    expect(page).toContain('name="user_code"');
    expect(page).not.toMatch(/FIRST_PARTY|\/api\/auth\/device|TRIAD SESSION/);
  });

  it("handles completion and errors before submitting a linked code", () => {
    expect(page).toMatch(
      /params.has\("error"\)[\s\S]+decision === "approved"[\s\S]+form.requestSubmit/,
    );
    expect(page).toContain("scoped OAuth tokens");
  });
});
