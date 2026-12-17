import { expect, it } from "vitest";

import { deviceName } from "../../src/better-auth/identity/device-name";

const APPLE = "AppleWebKit/537.36 (KHTML, like Gecko)";

it.each([
  [
    `Mozilla/5.0 (Linux; Android 10; K) ${APPLE} Chrome/154.0.0.0 Mobile Safari/537.36`,
    "Chrome on Android",
  ],
  [`Mozilla/5.0 (X11; Linux x86_64) ${APPLE} Chrome/154.0.0.0 Safari/537.36`, "Chrome on Linux"],
  [
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${APPLE} Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0`,
    "Edge on Windows",
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0",
    "Firefox on macOS",
  ],
  [
    `Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${APPLE} Version/26.0 Mobile/15E148 Safari/604.1`,
    "Safari on iPhone",
  ],
  [
    `Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${APPLE} CriOS/154.0.0.0 Mobile/15E148 Safari/604.1`,
    "Chrome on iPhone",
  ],
  ["curl/8.20.0", null],
  [undefined, null],
])("names %s as %s", (userAgent, name) => {
  expect(deviceName(userAgent)).toBe(name);
});
