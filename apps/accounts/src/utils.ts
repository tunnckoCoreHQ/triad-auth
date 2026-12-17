export function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function passkeyCancelled(cause: unknown): never {
  if (cause instanceof Error && cause.name === "NotAllowedError") {
    throw new Error("The passkey prompt was closed or timed out. Try again.");
  }
  throw cause;
}

export const disjunction = new Intl.ListFormat("en", { type: "disjunction" });
