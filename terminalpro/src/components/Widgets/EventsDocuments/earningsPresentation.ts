import type { CalendarRow } from "~/lib/eventsDocuments/calendar";
import type { CalendarField } from "~/lib/eventsDocuments/evidence";
export const measures = {
  eps: { title: "EPS", unit: "EPS per share", fields: ["eps_actual", "eps_consensus"] },
  revenue: {
    title: "Revenue",
    unit: "Revenue (monetary amount)",
    fields: ["revenue_actual", "revenue_consensus"],
  },
} as const;

export const labels: Record<CalendarField, string> = {
  eps_actual: "Actual EPS",
  eps_consensus: "Estimated EPS",
  revenue_actual: "Actual revenue",
  revenue_consensus: "Estimated revenue",
};

export const measureKeys = ["eps", "revenue"] as const;
export const controlClass =
  "rounded border border-ds-border bg-card px-2 py-1 focus-visible:outline focus-visible:outline-2";

export function rowKey(row: CalendarRow) {
  return `${row.symbol}:${row.generation}:${row.ordinal}`;
}

export function rowTitle(row: CalendarRow) {
  return `Report date ${row.reportDate} · listing row ${row.ordinal + 1}`;
}

export function units({ unit, currency, scale }: CalendarRow["fields"][CalendarField]) {
  const label =
    unit === "currency_per_share"
      ? "Currency per share"
      : unit === "currency"
        ? "Monetary amount"
        : unit;
  return `${label} · Currency ${currency ?? "Unknown"} · Source scale ${scale ?? "Unknown"}`;
}
