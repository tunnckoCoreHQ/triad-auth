import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

import { ReauthenticateError } from "../account";
import { signIn } from "../auth";
import { useDashboard } from "../dashboard";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./ui/alert-dialog";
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
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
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
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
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
              </AlertDialogFooter>
            </div>
          )}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}
