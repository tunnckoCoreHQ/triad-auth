import { isAccountScope } from "identity/account-scopes";
import { isDisclosureScope, type OptionalDisclosureScope } from "identity/disclosures";

import { PROFILE_TEXT, permissionLines } from "../disclosure-text";

function Lines({
  title,
  lines,
}: {
  title: string;
  lines: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <div className="border-rule grid gap-3 border-t pt-4">
      <h2 className="font-mono text-[0.7rem] tracking-widest uppercase">{title}</h2>
      <ul className="grid gap-2">
        {lines.map(([area, text]) => (
          <li key={area}>
            <span className="font-semibold">{area}</span>
            <span className="text-muted"> — {text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What an app sees, and what it can do. The consent screen and the list of apps say it the same way.
export function ScopeList({ scopes, sees, can }: { scopes: string[]; sees: string; can: string }) {
  const profile = scopes.filter(
    (scope): scope is OptionalDisclosureScope => scope !== "openid" && isDisclosureScope(scope),
  );
  const permissions = scopes.filter(isAccountScope);

  return (
    <>
      {scopes.includes("openid") && (
        <Lines
          title={sees}
          lines={[
            ["Your IDs", "one only for this app, your Triad account ID and your sign-in source ID"],
            ...profile.map((scope) => PROFILE_TEXT[scope]),
          ]}
        />
      )}
      {permissions.length > 0 && <Lines title={can} lines={permissionLines(permissions)} />}
    </>
  );
}
