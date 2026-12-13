import type { ObservationRef, SourceRow } from "./selection";

export function seriesKey(ref: ObservationRef) {
  return JSON.stringify([
    ref.source,
    ref.dataset,
    ref.instrument,
    ref.field,
    ref.basis,
    ref.unit,
    ref.currency,
    ref.scale,
    ref.revision,
    ref.institution ?? null,
    ref.frequency ?? null,
  ]);
}

type AlignedDate = { period: string; left?: SourceRow; right?: SourceRow };
export type SeriesAlignment =
  | {
      status: "ready";
      dates: AlignedDate[];
      series: [SourceRow, SourceRow];
      frequency: string | null;
      leftOnly: number;
      rightOnly: number;
      matched: number;
      sameScale: boolean;
      heatmapCompatible: boolean;
    }
  | { status: "unavailable"; reason: string };

export const unavailable = (reason: string) => ({
  status: "unavailable" as const,
  reason,
});

function isDate(period: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return false;
  const time = Date.parse(period);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === period;
}

function scale(ref: ObservationRef) {
  return JSON.stringify([ref.unit, ref.currency, ref.scale, ref.basis]);
}

function sameRelease(left: ObservationRef, right: ObservationRef) {
  return Boolean(
    left.releaseId &&
      left.releaseId === right.releaseId &&
      left.period === right.period &&
      left.revision === right.revision &&
      left.source === right.source &&
      left.dataset === right.dataset &&
      left.instrument === right.instrument &&
      left.unit === right.unit &&
      left.currency &&
      left.currency === right.currency &&
      left.scale === right.scale,
  );
}

/** A date can contribute at most one observation from either source edition. */
export function alignSeries(
  rows: readonly SourceRow[],
  keys: readonly string[],
  opening: readonly SourceRow[] = rows,
  allowSingleRelease = false,
): SeriesAlignment {
  if (keys.length !== 2 || keys[0] === keys[1])
    return unavailable("Select two distinct series to compare.");
  const periods = new Map<string, AlignedDate>();
  const series: Partial<Record<"left" | "right", SourceRow>> = {};
  for (const row of rows) {
    const key = seriesKey(row.ref);
    const side = key === keys[0] ? "left" : key === keys[1] ? "right" : undefined;
    if (!side) continue;
    const { period } = row.ref;
    if (!isDate(period))
      return unavailable("A dated comparison requires exact calendar dates.");
    const entry = periods.get(period) ?? { period };
    if (entry[side])
      return unavailable(
        "Multiple observations on one date require a verified aggregation method.",
      );
    entry[side] = row;
    series[side] = row;
    periods.set(period, entry);
  }
  // Filters can empty either side. Use opening metadata for its identity while keeping its dates empty.
  const left = series.left ?? opening.find((row) => seriesKey(row.ref) === keys[0]);
  const right = series.right ?? opening.find((row) => seriesKey(row.ref) === keys[1]);
  if (!left || !right)
    return unavailable("Both series need source metadata in the opening selection.");
  const release =
    allowSingleRelease && opening.length === 2 && sameRelease(left.ref, right.ref);
  if (
    allowSingleRelease &&
    !release &&
    left.ref.dataset === "fmp_calendar_earnings" &&
    right.ref.dataset === left.ref.dataset
  )
    return unavailable(
      "A release comparison requires verified figures from the same release with matching units, currency and scale.",
    );
  const frequency = left.ref.frequency ?? null;
  if (!release && (!frequency?.trim() || frequency !== right.ref.frequency))
    return unavailable(
      "Both series must declare the same frequency for exact-date alignment.",
    );
  const dates = [...periods.values()].sort((a, b) => a.period.localeCompare(b.period));
  const leftOnly = dates.filter((d) => !d.right).length;
  const rightOnly = dates.filter((d) => !d.left).length;
  const sameScale = release || scale(left.ref) === scale(right.ref);
  return {
    status: "ready",
    dates,
    series: [left, right],
    frequency: release ? null : frequency,
    leftOnly,
    rightOnly,
    matched: dates.length - leftOnly - rightOnly,
    sameScale,
    heatmapCompatible:
      sameScale &&
      left.ref.field === right.ref.field &&
      left.ref.instrument !== right.ref.instrument,
  };
}
