import { createContext, useContext } from "react";

import type { Account } from "./account";
import type { DeviceSession } from "./device-sessions";

type Dashboard = {
  account: Account;
  // Every account signed in on this browser, and the one this tab shows.
  sessions: DeviceSession[];
  session?: DeviceSession;
  // The dialog to open again after the person signed in for it.
  reopen: string;
  refresh: () => Promise<void>;
  fail: (cause: unknown) => void;
};

const DashboardContext = createContext<Dashboard | undefined>(undefined);

export const DashboardProvider = DashboardContext.Provider;

export function useDashboard(): Dashboard {
  const dashboard = useContext(DashboardContext);
  if (!dashboard) {
    throw new Error("This part of Accounts needs the dashboard around it.");
  }

  return dashboard;
}
