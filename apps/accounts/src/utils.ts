export function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatDay(value: string) {
  return new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function passkeyCancelled(cause: unknown): never {
  if (cause instanceof Error && cause.name === "NotAllowedError") {
    throw new Error("The passkey prompt was closed or timed out. Try again.");
  }
  throw cause;
}

export const disjunction = new Intl.ListFormat("en", { type: "disjunction" });

// Keeps the prefix and both ends. A URL stays whole, so nobody can hide a host in the middle.
export function shortId(value: string): string {
  if (value.length <= 24 || value.includes("://")) {
    return value;
  }
  const prefix = /^(?:(?:[a-z]+_)+|0x)/.exec(value)?.[0] ?? "";

  return `${value.slice(0, prefix.length + 6)}…${value.slice(-6)}`;
}
