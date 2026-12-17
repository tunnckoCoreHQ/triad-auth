import { createFileRoute } from "@tanstack/react-router";
import { Laptop } from "lucide-react";

import { remove, type Session } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { PageTitle } from "../../components/page-title";
import { Badge } from "../../components/panel";
import { Row, Rows } from "../../components/rows";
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
      <Rows>
        {account.sessions.map((session) => (
          <SessionRow key={session.id} session={session} />
        ))}
      </Rows>
    </>
  );
}

function SessionRow({ session }: { session: Session }) {
  const { refresh } = useDashboard();
  const name = sessionName(session);
  const signedIn = formatDate(session.createdAt);

  return (
    <Row
      icon={<Laptop />}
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
