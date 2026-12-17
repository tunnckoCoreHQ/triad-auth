import { describe, expect, it } from "vitest";
import { passkeyPrfResult } from "wallets/prf";

const bytes = Uint8Array.from({ length: 32 }, (_, index) => index * 7);
const result = (first: unknown) => ({ prf: { results: { first } } });

describe("passkey PRF result", () => {
  it.each([
    ["the ArrayBuffer of the standard", bytes.buffer],
    ["a view of a larger buffer", new Uint8Array([...bytes, 1, 2, 3]).subarray(0, 32)],
    ["the plain array that the 1Password extension returns", [...bytes]],
  ])("reads %s", (_, first) => {
    expect([...passkeyPrfResult(result(first))]).toEqual([...bytes]);
  });

  it.each([
    ["no extension result", {}],
    ["no PRF support", { prf: { enabled: false } }],
    ["a short result", result(bytes.slice(0, 16).buffer)],
    ["values that are not bytes", result(Array.from({ length: 32 }, () => 256))],
    ["text", result("a".repeat(32))],
  ])("refuses %s", (_, extensionResults) => {
    expect(() => passkeyPrfResult(extensionResults)).toThrow("required PRF result");
  });
});
