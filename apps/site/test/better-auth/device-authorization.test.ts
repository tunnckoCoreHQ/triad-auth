import { describe, expect, it } from "vitest";

import {
  createTriadDeviceAuthorization,
  DEVICE_AUTHORIZATION_EXPIRES_IN,
  DEVICE_AUTHORIZATION_INTERVAL,
  DEVICE_AUTHORIZATION_VERIFICATION_URI,
} from "../../src/better-auth/device";

describe("Triad Better Auth device authorization", () => {
  it("exports a composable plugin with fixed device policy", () => {
    const plugin = createTriadDeviceAuthorization();

    expect(plugin.id).toBe("device-authorization");
    expect(plugin.options).toMatchObject({
      expiresIn: DEVICE_AUTHORIZATION_EXPIRES_IN,
      interval: DEVICE_AUTHORIZATION_INTERVAL,
      verificationUri: DEVICE_AUTHORIZATION_VERIFICATION_URI,
    });
    expect(DEVICE_AUTHORIZATION_EXPIRES_IN).toBe("10m");
    expect(DEVICE_AUTHORIZATION_INTERVAL).toBe("5s");
    expect(DEVICE_AUTHORIZATION_VERIFICATION_URI).toBe("/device/verify");
  });
});
