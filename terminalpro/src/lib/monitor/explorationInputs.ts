import type { MonitorContext } from "./contract";
import { savedMonitor } from "./saved";

export type ChartWindow = Readonly<MonitorContext["window"]>;
export type DateBounds = Pick<ChartWindow, "start" | "end">;
export type RangeInputs = Readonly<{
  axis: "date" | "fiscal" | "expiry";
  shared: ChartWindow;
  window: ChartWindow;
  coverage: Readonly<{
    first: string;
    last: string;
    gaps: number | null;
    excluded: number;
  }> | null;
  limit?: string;
  onChange: (window: ChartWindow) => void;
  onApplyAll: (window: ChartWindow) => void;
}>;

// A local chart selection can move its endpoints but cannot move the as-of boundary.
export function chartDates(
  shared: ChartWindow,
  bounds: DateBounds = shared,
): ChartWindow {
  return Object.freeze(
    savedMonitor.shape.window.parse({
      ...shared,
      start: bounds.start,
      end: bounds.end,
    }),
  );
}

type Topic = Readonly<{
  role: MonitorContext["role"];
  instrument: string;
  window: ChartWindow;
}>;
export type NewsListing = Readonly<
  { key: string; symbol: string } & (
    | { kind: "direct" }
    | { kind: "proxy"; relationship: string }
  )
>;
export type ReportingTopic = Topic &
  Readonly<{ listing: NewsListing | null; page: number }>;

// The caller supplies the listing from the verified monitor selection or resolver.
// Bind its identity to the request so late headlines cannot follow a changed proxy.
export function reportingTopic(
  topic: Topic,
  listing: NewsListing | null,
  page: number,
): ReportingTopic {
  if (!Number.isSafeInteger(page) || page < 0) throw new Error("Invalid news page.");
  if (listing) {
    const [provider, venue, ticker] = listing.key.split(":");
    if (provider !== "fmp" || !venue || !ticker || ticker !== listing.symbol)
      throw new Error("Check the news listing.");
    if (
      listing.kind === "direct"
        ? listing.key !== topic.instrument
        : !listing.relationship.trim()
    )
      throw new Error("Check the listing relationship.");
  }
  return Object.freeze({
    role: topic.role,
    instrument: topic.instrument,
    window: chartDates(topic.window),
    listing: listing && Object.freeze({ ...listing }),
    page,
  });
}
