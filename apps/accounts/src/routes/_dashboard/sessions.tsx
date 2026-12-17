import { createFileRoute } from "@tanstack/react-router";
import { Checkbox, CheckboxGroup, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Laptop } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { endOtherSessions, remove, type Session } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { FinalAction } from "../../components/final-action";
import { PageTitle } from "../../components/page-title";
import { Badge } from "../../components/panel";
import { Row, Rows } from "../../components/rows";
import { useDashboard } from "../../dashboard";
import { forgetAccount, sessionName } from "../../device-sessions";
import { formatDate } from "../../utils";

export const Route = createFileRoute("/_dashboard/sessions")({ component: Sessions });

function Sessions() {
  const { account, refresh } = useDashboard();
  const others = account.sessions.filter(({ current }) => !current);
  const [checked, setChecked] = useState<string[]>([]);
  const selected = others.filter(({ id }) => checked.includes(id));
  const several = others.length > 1;

  return (
    <>
      <PageTitle title="Sessions">
        Each browser or device where this account is signed in to Triad. End the ones you don’t
        recognize.
      </PageTitle>
      <CheckboxGroup
        value={selected.map(({ id }) => id)}
        onValueChange={setChecked}
        allValues={others.map(({ id }) => id)}
        aria-label="Sessions"
        className="grid min-w-0 gap-3"
      >
        {several && (
          <div className="flex min-h-11 items-center justify-between gap-4 pl-4 sm:pl-6">
            <label className="flex min-h-11 cursor-pointer items-center gap-4">
              <Check parent />
              {selected.length ? `${selected.length} selected` : "Select all others"}
            </label>
            {selected.length > 0 && <EndSelected sessions={selected} />}
          </div>
        )}
        <Rows>
          {account.sessions.map((session) => (
            <SessionRow key={session.id} session={session} selectable={several} />
          ))}
        </Rows>
      </CheckboxGroup>
      {others.length > 0 && (
        <FinalAction
          title="End all other sessions"
          detail="Every other browser and device must sign in to Triad again. This browser stays signed in."
        >
          <ConfirmDialog
            id="end-other-sessions"
            variant="destructive"
            trigger="End all others"
            label="End all other sessions"
            title="End all other sessions?"
            description={ENDED}
            confirm="Ends every Triad session of this account except the one in this browser"
            action="End all others"
            pending="Ending sessions"
            onConfirm={async () => {
              await endOtherSessions();
              await refresh();
            }}
          />
        </FinalAction>
      )}
    </>
  );
}

const ENDED =
  "Those browsers and devices must sign in again to use Triad. Apps that are already signed in there stay signed in.";

function Check(props: ComponentProps<typeof Checkbox>) {
  return (
    <Checkbox
      {...props}
      className="group border-muted data-[checked]:border-signal data-[indeterminate]:border-signal relative grid size-5 shrink-0 cursor-pointer place-items-center border after:absolute after:-inset-3"
    >
      <CheckboxIndicator className="bg-signal size-2.5 group-data-[indeterminate]:h-0.5" />
    </Checkbox>
  );
}

function EndSelected({ sessions }: { sessions: Session[] }) {
  const { refresh } = useDashboard();
  const what = sessions.length === 1 ? "1 session" : `${sessions.length} sessions`;

  return (
    <ConfirmDialog
      id="end-selected-sessions"
      variant="destructive"
      trigger={`End ${what}`}
      label={`End ${what}`}
      title={`End ${what}?`}
      description={ENDED}
      confirm={`Ends ${what} of this account: ${sessions.map(sessionName).join(", ")}`}
      action={`End ${what}`}
      pending="Ending sessions"
      onConfirm={async () => {
        await Promise.all(sessions.map(({ id }) => remove("sessions", id)));
        await refresh();
      }}
    />
  );
}

function SessionRow({ session, selectable }: { session: Session; selectable: boolean }) {
  const { refresh } = useDashboard();
  const name = sessionName(session);
  const signedIn = formatDate(session.createdAt);

  return (
    <Row
      icon={<Laptop />}
      select={
        selectable &&
        (session.current ? (
          <span className="size-5 shrink-0" />
        ) : (
          <Check value={session.id} aria-label={`Select ${name}, signed in ${signedIn}`} />
        ))
      }
      title={name}
      badge={session.current && <Badge>This browser</Badge>}
      detail={`Signed in ${signedIn} · Expires ${formatDate(session.expiresAt)}`}
    >
      <ConfirmDialog
        id={`end-session-${session.id}`}
        trigger="End session"
        label={`End session: ${name}, signed in ${signedIn}`}
        title={session.current ? "End this session?" : "End that session?"}
        description={
          session.current
            ? "This signs the account out of Triad in this browser, like Sign out."
            : "That browser or device must sign in again to use Triad. Apps that are already signed in there stay signed in."
        }
        confirm={`Ends the Triad session signed in ${signedIn}`}
        action="End session"
        pending="Ending session"
        onConfirm={async () => {
          await remove("sessions", session.id);
          if (session.current) {
            await forgetAccount();
            return;
          }
          await refresh();
        }}
      />
    </Row>
  );
}
