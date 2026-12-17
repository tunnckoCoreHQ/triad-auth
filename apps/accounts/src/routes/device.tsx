import { createFileRoute } from "@tanstack/react-router";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { CircleCheck, CircleX } from "lucide-react";
import { useEffect, useState } from "react";

import { origin } from "../auth";
import { Failure, Loading, Screen } from "../components/screen";
import { Button } from "../components/ui/button";

export const Route = createFileRoute("/device")({ component: Device });

const USER_CODE_PATTERN = "[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}";
const userCode = new RegExp(`^(?:${USER_CODE_PATTERN})$`, "v");

function review(code: string) {
  const query = new URLSearchParams({ user_code: code.replace("-", "").toUpperCase() });
  location.assign(`${origin}/api/auth/oauth2/authorize?${query}`);
}

function Device() {
  const [query] = useState(() => new URLSearchParams(location.search));
  const [code, setCode] = useState(query.get("user_code") ?? "");
  const [opening, setOpening] = useState(false);
  const decision = query.get("status");
  const failed = query.has("error") || query.has("error_description");
  const decided = decision === "approved" || decision === "denied";

  useEffect(() => {
    if (!decided && !failed && userCode.test(code)) {
      setOpening(true);
      review(code);
    }
  }, []);

  if (decided) {
    const approved = decision === "approved";
    const Icon = approved ? CircleCheck : CircleX;

    return (
      <Screen
        eyebrow="Device authorization"
        title="Device"
        accent={approved ? "authorized." : "denied."}
      >
        <p role="status" className="flex items-start gap-3">
          <Icon
            className={approved ? "text-signal size-5 shrink-0" : "text-danger size-5 shrink-0"}
            aria-hidden="true"
          />
          {approved
            ? "The app on your device can now finish signing in. You can close this page."
            : "The device cannot use this code. You can close this page."}
        </p>
      </Screen>
    );
  }

  return (
    <Screen
      eyebrow="Device authorization"
      title="Authorize"
      accent="a device."
      lede="Enter the code shown on your device. You review the app and its permissions before you approve."
    >
      {failed && (
        <Failure
          error={
            new Error(
              "The request could not be completed. Check the code or start again on your device.",
            )
          }
        />
      )}
      {opening ? (
        <Loading>Opening the request…</Loading>
      ) : (
        <form
          className="border-rule bg-surface grid gap-4 border p-4 sm:grid-cols-[1fr_auto] sm:items-end sm:p-6"
          onSubmit={(event) => {
            event.preventDefault();
            setOpening(true);
            review(code);
          }}
        >
          <Field className="grid gap-2">
            <FieldLabel className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">
              Device code
            </FieldLabel>
            <Input
              value={code}
              onValueChange={setCode}
              required
              maxLength={9}
              pattern={USER_CODE_PATTERN}
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCD-2345"
              className="border-rule bg-ink placeholder:text-muted/60 focus-visible:border-paper min-h-11 border px-3 font-mono text-lg tracking-widest uppercase"
            />
          </Field>
          <Button type="submit">Review request</Button>
        </form>
      )}
    </Screen>
  );
}
