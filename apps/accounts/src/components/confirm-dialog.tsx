import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog";
import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

import { ReauthenticateError } from "../account";
import { signIn } from "../auth";
import { useDashboard } from "../dashboard";
import { Button, buttonVariants } from "./ui/button";

type Props = {
  id: string;
  trigger: ReactNode;
  label: string;
  title: string;
  description: ReactNode;
  confirm: string;
  action: string;
  pending: string;
  variant?: "outline" | "destructive";
  onConfirm: () => Promise<unknown>;
};

export function ConfirmDialog({
  id,
  trigger,
  label,
  title,
  description,
  confirm,
  action,
  pending,
  variant = "outline",
  onConfirm,
}: Props) {
  const { reopen } = useDashboard();

  return (
    <AlertDialog defaultOpen={reopen === id} pendingAnnouncement={pending}>
      <AlertDialogTrigger className={buttonVariants({ variant })} aria-label={label}>
        {trigger}
      </AlertDialogTrigger>
      <AlertDialogBackdrop className="bg-ink/80 fixed inset-0 backdrop-blur-sm" />
      <AlertDialogContent className="border-rule bg-surface text-paper fixed inset-x-0 bottom-0 m-0 grid max-h-[85svh] w-full max-w-none gap-5 overflow-y-auto border-t p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[30rem] sm:-translate-1/2 sm:border">
        <div className="grid gap-2">
          <AlertDialogTitle className="text-xl font-bold">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-muted">{description}</AlertDialogDescription>
        </div>
        <AlertDialogClose
          value="confirm"
          action={onConfirm}
          data-agent-confirm={confirm}
          render={(props, state) => (
            <div className="grid gap-4">
              {state.error instanceof Error && (
                <p role="alert" className="border-danger text-danger border-l-2 pl-3 text-sm">
                  {state.error.message}
                </p>
              )}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <AlertDialogClose className={buttonVariants({ variant: "outline" })}>
                  Cancel
                </AlertDialogClose>
                {state.error instanceof ReauthenticateError ? (
                  <Button
                    data-agent-confirm={confirm}
                    onClick={() => signIn("login", `${location.pathname}${location.search}#${id}`)}
                  >
                    Sign in again
                  </Button>
                ) : (
                  <button
                    {...props}
                    className={buttonVariants({
                      variant: variant === "destructive" ? "danger" : "default",
                    })}
                  >
                    {state.pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                    {state.pending ? pending : action}
                  </button>
                )}
              </div>
            </div>
          )}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}
