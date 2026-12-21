import { Check, ChevronDown, LoaderCircle, LogOut, Plus } from "lucide-react";

import { signIn } from "../auth";
import { useDashboard } from "../dashboard";
import { signOut, sourceName, switchAccount } from "../device-sessions";
import { shortId } from "../utils";
import { Avatar } from "./avatar";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

// The account this page shows, the others on this browser, and the way out.
export function AccountBar() {
  const { account, session, sessions, refresh, fail } = useDashboard();
  const name = session?.label ?? account.identity.account_sub;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Account"
          className="border-rule hover:border-paper flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 border p-1 pr-2.5 text-left"
        >
          <Avatar name={name} tone="account" />
          <span className="grid min-w-0 max-sm:sr-only">
            <span className="max-w-44 truncate text-sm leading-tight font-semibold">
              {shortId(name)}
            </span>
            <span className="text-muted truncate text-xs leading-tight">
              {session ? sourceName(session.provider) : "Triad account"}
            </span>
          </span>
          <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[70svh] w-72 overflow-y-auto">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Signed in on this browser</DropdownMenuLabel>
            {sessions.map((other) => {
              const label = other.label ?? other.accountSub;
              const current = other.accountSub === account.identity.account_sub;

              return (
                <DropdownMenuItem
                  key={other.token}
                  label={`${label} ${sourceName(other.provider)}`}
                  onSelect={() =>
                    current ? undefined : switchAccount(other).then(refresh).catch(fail)
                  }
                >
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-semibold">{shortId(label)}</span>
                    <span className="text-muted text-xs">{sourceName(other.provider)}</span>
                  </span>
                  {current && (
                    <Check className="text-signal size-4 shrink-0" aria-label="Current" />
                  )}
                  <LoaderCircle
                    className="hidden size-4 shrink-0 animate-spin in-data-pending:block"
                    aria-hidden="true"
                  />
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => signIn("select_account").catch(fail)}>
            <Plus className="size-4" aria-hidden="true" /> Add account
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        aria-label="Sign out"
        title={`Sign ${shortId(name)} out of Triad in this browser`}
        data-agent-confirm={`Signs ${name} out of Triad in this browser`}
        onClick={() => signOut().catch(fail)}
        variant="outline"
        className="size-11 px-0 data-pending:opacity-50"
      >
        <LogOut className="size-4" aria-hidden="true" />
      </Button>
    </>
  );
}
