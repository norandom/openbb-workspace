import type { ReactNode } from "react";
import type { MonitorRequest, Snapshot } from "~/lib/monitor/contract";
import type { MonitorChange } from "~/lib/monitor/saved";
import type { Display, project } from "./display";
import type { MonitorRow } from "./Tables";

export type ViewInput = {
  request: MonitorRequest;
  benchmarks?: string[];
  snapshot: Snapshot;
  projection: ReturnType<typeof project>;
  inspected?: Display;
  change: (change: MonitorChange) => void;
  select: (id: string) => void;
  inspect: (display: Display) => void;
  openIssuer?: (destination: "annual_review" | "company_research", id: string) => void;
};
export type MarketView = {
  rows: readonly MonitorRow[];
  context: ReactNode;
  footer: ReactNode;
  heading: ReactNode;
  detail?: ReactNode;
  watchlistTitle: string;
  contextTitle: string;
};
