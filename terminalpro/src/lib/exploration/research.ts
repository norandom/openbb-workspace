import { seriesKey } from "./alignment";
import type { ObservationRef, SourceRow } from "./selection";

export const researchWidgets = {
  "research-chart": "Research chart",
  "dated-evidence": "Dated evidence",
} as const;
export type ResearchWidget = keyof typeof researchWidgets;

/** The adapter invalidates its opening grant on expiry, edition change or loss of access. */
export type ResearchAccess = {
  independent?: (scope: AbortController) => ResearchAccess;
  signal: AbortSignal;
  authorize: (
    widget: ResearchWidget,
    rows: readonly SourceRow[],
    signal: AbortSignal,
  ) => Promise<boolean>;
};

function priceAxis({ unit, currency }: ObservationRef) {
  if ((unit === "percent" || unit === "%") && !currency) return "percent";
  if (currency === "USD" && ["currency-per-share", "USD/share"].includes(unit))
    return "price_usd";
}

type ResearchSeries = {
  id: string;
  label: string;
  description: string;
  points: { label: string; value: string; display: string }[];
};
function compact(value: string) {
  return value.length > 12 ? `${value.slice(0, 11)}…` : value;
}

function researchSeries(
  ref: ObservationRef,
  id: string,
  labels: Set<string>,
): ResearchSeries {
  const base = `${compact(ref.instrument)} · ${compact(ref.field)}`;
  let label = base;
  let ordinal = 1;
  while (labels.has(label)) label = `${base} (${++ordinal})`;
  labels.add(label);
  const description = [
    ref.instrument,
    ref.field,
    ref.source,
    ref.dataset,
    ref.revision,
    ref.institution,
    ref.frequency,
    ref.unit,
  ]
    .filter(Boolean)
    .join(" · ");
  return { id, label, description, points: [] };
}

export type ResearchChartProjection =
  | { status: "ready"; axis: "percent" | "price_usd"; series: ResearchSeries[] }
  | { status: "unavailable"; reason: string };

type ChartEligibility =
  | { status: "ready"; axis: "percent" | "price_usd" }
  | { status: "unavailable"; reason: string };

export function researchChartEligibility(
  refs: readonly ObservationRef[],
): ChartEligibility {
  const first = refs[0];
  const axis = first && priceAxis(first);
  if (!axis || refs.some((ref) => priceAxis(ref) !== axis || ref.scale !== "1"))
    return {
      status: "unavailable",
      reason:
        "The research chart supports unscaled percentages or USD share prices on one axis.",
    };
  const dates = new Set<string>();
  for (const ref of refs) {
    if (ref.basis !== first.basis || ref.frequency !== first.frequency)
      return {
        status: "unavailable",
        reason: "Select observations with a common basis and frequency.",
      };
    const time = Date.parse(ref.period);
    if (
      !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== ref.period
    )
      return {
        status: "unavailable",
        reason: "The research chart requires dated observations.",
      };
    const dateId = JSON.stringify([seriesKey(ref), ref.period]);
    if (dates.has(dateId))
      return {
        status: "unavailable",
        reason:
          "Multiple observations in a series share a date. Inspect one row or narrow the filter.",
      };
    dates.add(dateId);
  }
  return { status: "ready", axis };
}

export function researchChart(
  rows: readonly SourceRow[],
): ResearchChartProjection {
  const eligibility = researchChartEligibility(rows.map((row) => row.ref));
  if (eligibility.status === "unavailable") return eligibility;
  const series = new Map<string, ResearchSeries>();
  const labels = new Set<string>();
  for (const { ref, amount } of rows) {
    if (!Number.isFinite(Number(amount)))
      return {
        status: "unavailable",
        reason: "This value exceeds the research chart’s numeric range.",
      };
    const id = seriesKey(ref);
    const entry = series.get(id) ?? researchSeries(ref, id, labels);
    entry.points.push({ label: ref.period, value: amount, display: amount });
    series.set(id, entry);
  }
  return { ...eligibility, series: [...series.values()] };
}
