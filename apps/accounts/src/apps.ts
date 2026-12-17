import type { App } from "./account";
import { shortId } from "./utils";

export function byApproval(apps: App[]): App[] {
  return apps.toSorted((a, b) => b.approvedAt.localeCompare(a.approvedAt));
}

// A client is known by its web address, or by an ID that Triad gave it.
export function appHost(app: App): string {
  return URL.canParse(app.id) ? new URL(app.id).host : shortId(app.id);
}
