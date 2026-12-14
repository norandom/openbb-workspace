import { describe, expect, it } from "vitest";
import {
  chartSeriesView,
  compatibleSeries,
} from "~/components/General/Table/Chart/journeySeriesData";
import { seriesKey } from "~/lib/exploration/alignment";
import { createSelection, type SourceRow } from "~/lib/exploration/selection";

function observation(
  field: string,
  period: string,
  unit = "currency",
  currency = "USD",
): SourceRow {
  return {
    ref: {
      instrument: "MSFT",
      dataset: "equity/fundamental/income",
      field,
      source: "FMP",
      revision: "2026-01-01",
      period,
      basis: "full_year",
      frequency: "full_year",
      unit,
      currency,
      scale: "1",
      rowId: field + period,
    },
    amount: "12",
    sourceLink: "OpenBB",
  };
}
function view(rows: SourceRow[]) {
  const projection = createSelection({
    revision: "2026-01-01",
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [],
  });
  if (projection.status !== "ready") throw Error(projection.reason);
  return projection;
}
describe("Add series from the acquired statement", () => {
  const revenue = observation("revenue", "2025-06-30");
  const profit = observation("gross_profit", "2025-06-30");
  const old = observation("gross_profit", "2024-06-30");
  const eps = observation("eps", "2025-06-30", "currency/share");
  const primary = view([revenue]);
  const receipt = view([revenue, profit, old, eps]);
  it("adds only the matching dates from the requested compatible field", () => {
    const key = seriesKey(profit.ref);
    expect(
      compatibleSeries(primary, receipt).get(key)?.choice.reason,
    ).toBeUndefined();
    expect(chartSeriesView(primary, receipt, [key]).rows).toEqual([
      revenue,
      profit,
    ]);
    expect(primary.rows).toEqual([revenue]);
  });
  it("withholds incompatible fields even if a saved chart asks for them", () => {
    const key = seriesKey(eps.ref);
    expect(compatibleSeries(primary, receipt).get(key)?.choice.reason).toMatch(
      /units/,
    );
    expect(chartSeriesView(primary, receipt, [key])).toBe(primary);
    expect(chartSeriesView(primary, undefined, [seriesKey(profit.ref)])).toBe(
      primary,
    );
  });
});
