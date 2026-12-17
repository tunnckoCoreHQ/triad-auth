import { createFileRoute } from "@tanstack/react-router";

import { remove, type Session } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { PageTitle } from "../../components/page-title";
import { Badge } from "../../components/panel";
import { useDashboard } from "../../dashboard";
import { forgetAccount, sessionName } from "../../device-sessions";
import { formatDate } from "../../utils";

export const Route = createFileRoute("/_dashboard/sessions")({ component: Sessions });

function Sessions() {
  const { account } = useDashboard();

  return (
    <>
      <PageTitle title="Sessions">
        Each browser or device where this account is signed in to Triad. End the ones you don’t
        recognize.
      </PageTitle>
      <ul className="border-rule bg-surface divide-rule divide-y border">
        {account.sessions.map((session) => (
          <SessionRow key={session.id} session={session} />
        ))}
      </ul>
    </>
  );
}

function SessionRow({ session }: { session: Session }) {
  const { refresh } = useDashboard();
  const name = sessionName(session);
  const signedIn = formatDate(session.createdAt);

  return (
    <li className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="grid gap-1">
        {session.current && <Badge>This browser</Badge>}
        <h2 className="font-semibold">{name}</h2>
        <p className="text-muted text-sm">
          Signed in {signedIn} · Expires {formatDate(session.expiresAt)}
        </p>
      </div>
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
    </li>
  );
}
