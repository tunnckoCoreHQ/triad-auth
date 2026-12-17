import { createHash } from "node:crypto";

// Pages that a Client Application may open in a popup keep their opener.
const popupPaths = ["/sign-in", "/consent", "/wallet/authorize"];

export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, body = ""]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
  );
}

export function securityHeaders(html: string, issuer: string): string {
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(html).join(" ")}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${issuer}`,
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");

  return [
    "/*",
    `  Content-Security-Policy: ${policy}`,
    "  Cross-Origin-Opener-Policy: same-origin",
    "  X-Frame-Options: DENY",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: no-referrer",
    "  Permissions-Policy: camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
    ...popupPaths.flatMap((path) => [
      "",
      path,
      "  ! Cross-Origin-Opener-Policy",
      "  Cross-Origin-Opener-Policy: unsafe-none",
    ]),
    "",
  ].join("\n");
}
