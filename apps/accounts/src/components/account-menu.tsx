import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Check, ChevronsUpDown, LoaderCircle, LogOut, Plus } from "lucide-react";

import { signIn } from "../auth";
import { useDashboard } from "../dashboard";
import { signOut, sourceName, switchAccount } from "../device-sessions";
import { shortId } from "../utils";
import { Avatar } from "./avatar";

const ITEM = "data-highlighted:bg-ink flex min-h-12 cursor-pointer items-center gap-3 px-3 text-sm";

// The account this page shows, the others on this browser, and the way out.
export function AccountMenu() {
  const { account, session, sessions, refresh, fail } = useDashboard();
  const name = session?.label ?? account.identity.account_sub;

  return (
    <Menu>
      <MenuTrigger
        aria-label="Account"
        className="border-rule bg-surface hover:border-paper flex min-h-14 w-full min-w-0 cursor-pointer items-center gap-3 border p-2 pr-3 text-left"
      >
        <Avatar name={name} tone="account" />
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-sm font-semibold">{shortId(name)}</span>
          <span className="text-muted truncate text-xs">
            {session ? sourceName(session.provider) : "Triad account"}
          </span>
        </span>
        <ChevronsUpDown className="text-muted size-4 shrink-0" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent
        align="start"
        className="border-rule bg-surface text-paper max-h-[70svh] w-(--anchor-width) overflow-y-auto border p-1"
      >
        <MenuGroup>
          <MenuGroupLabel className="text-muted px-3 py-2 font-mono text-[0.7rem] tracking-widest uppercase">
            Signed in on this browser
          </MenuGroupLabel>
          {sessions.map((other) => {
            const label = other.label ?? other.accountSub;
            const current = other.accountSub === account.identity.account_sub;

            return (
              <MenuItem
                key={other.token}
                label={`${label} ${sourceName(other.provider)}`}
                className={ITEM}
                onSelect={() =>
                  current ? undefined : switchAccount(other).then(refresh).catch(fail)
                }
              >
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-semibold">{shortId(label)}</span>
                  <span className="text-muted text-xs">{sourceName(other.provider)}</span>
                </span>
                {current && <Check className="text-signal size-4 shrink-0" aria-label="Current" />}
                <LoaderCircle
                  className="hidden size-4 shrink-0 animate-spin in-data-pending:block"
                  aria-hidden="true"
                />
              </MenuItem>
            );
          })}
        </MenuGroup>
        <MenuSeparator className="border-rule my-1 border-t" />
        <MenuItem className={ITEM} onSelect={() => signIn("select_account").catch(fail)}>
          <Plus className="size-4" aria-hidden="true" /> Add account
        </MenuItem>
        <MenuItem
          className={ITEM}
          data-agent-confirm={`Signs ${name} out of Triad in this browser`}
          onSelect={() => signOut().catch(fail)}
        >
          <LogOut className="size-4" aria-hidden="true" /> Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
