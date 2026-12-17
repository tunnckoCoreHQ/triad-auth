import type { App } from "../account";
import { clientId } from "../auth";
import { shortId } from "../utils";
import { Avatar } from "./avatar";
import { Badge } from "./panel";

export function byApproval(apps: App[]): App[] {
  return apps.toSorted((a, b) => b.approvedAt.localeCompare(a.approvedAt));
}

// A client is known by its web address, or by an ID that Triad gave it.
export function appHost(app: App): string {
  return URL.canParse(app.id) ? new URL(app.id).host : shortId(app.id);
}

export function AppSummary({ app }: { app: App }) {
  return (
    <>
      <Avatar name={app.name} tone="app" />
      <span className="grid min-w-0 text-left">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-semibold">{app.name}</span>
          {app.id === clientId() && <Badge>This app</Badge>}
        </span>
        <span className="text-muted truncate text-sm">{appHost(app)}</span>
      </span>
    </>
  );
}
