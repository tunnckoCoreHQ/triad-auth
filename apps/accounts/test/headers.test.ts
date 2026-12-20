import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { inlineScriptHashes, securityHeaders } from "../headers.ts";

const html = `<html><head><script type="module" src="/assets/index.js"></script></head>
<body><script data-tsr-stream-part="">self.$_TSR={}</script><script>document.currentScript.remove()</script></body></html>`;

function digest(body: string) {
  return `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
}

void test("only inline scripts are hashed", () => {
  assert.deepEqual(inlineScriptHashes(html), [
    digest("self.$_TSR={}"),
    digest("document.currentScript.remove()"),
  ]);
});

void test("the policy allows the stage issuer and keeps popups working", () => {
  const headers = securityHeaders(html, "https://pr-7.nightly.triad-auth.wgw.lol");

  assert.match(headers, /connect-src 'self' https:\/\/pr-7\.nightly\.triad-auth\.wgw\.lol;/);
  assert.match(headers, /script-src 'self' 'sha256-[^']+' 'sha256-[^']+';/);
  assert.match(
    headers,
    /\/consent\n {2}! Cross-Origin-Opener-Policy\n {2}Cross-Origin-Opener-Policy: unsafe-none/,
  );
  assert.ok(headers.indexOf("/*") < headers.indexOf("/consent"));
});

void test("the issuer may keep the client metadata for 5 minutes", () => {
  assert.match(
    securityHeaders(html, "https://triad-auth.wgw.lol"),
    /\/client\.json\n {2}Cache-Control: public, max-age=300\n/,
  );
});
