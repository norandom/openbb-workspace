import { expect, it, vi } from "vitest";
import {
  acquire,
  FRED_WIDGET,
  fredSelection,
  fredSource,
} from "~/components/General/Table/fredExploration";
import { parseFinancialEvidence } from "~/lib/companyResearch/financialEnvelope";

const field = {
  definition: "Retail",
  source: "fred",
  effective_frequency: "Monthly",
  unit: "Millions of Dollars",
  seasonal_adjustment: "Seasonally Adjusted",
};
const metadata = {
  schema_version: 1,
  dataset: "economy.fred_series",
  provider: "fred",
  source: { endpoint: "series/observations" },
  retrieved_at: "2026-03-01T10:00:00Z",
  effective_query: { symbol: "RSAFS,RPI", limit: 100000, aggregation_method: "eop" },
  fields: { RSAFS: field, RPI: { ...field, definition: "Income" } },
  bounds: { returned_count: 2 },
};
function fixture(change = {}) {
  return parseFinancialEvidence("test", {
    results: [
      { date: "2026-01-01", RSAFS: "12.30", RPI: 7 },
      { date: "2026-02-01", RSAFS: 0, RPI: null },
    ],
    extra: { results_metadata: { __qopenbb_financial__: { ...metadata, ...change } } },
  });
}
it("keeps the active FRED field first and filters sparse dates without rounding", () => {
  const evidence = fixture();
  expect(evidence.metadata.status).toBe("known");
  const selected = fredSelection(evidence, "RPI", [0]);
  expect(selected?.rows.map((r) => r.amount)).toEqual(["7", "12.30"]);
  expect(selected?.excluded).toEqual(1);
  expect(selected?.rows[1].ref.institution).toEqual("U.S. Census Bureau");
  expect(fredSelection(evidence, "RSAFS", [1])?.rows[0].amount).toBe("0");
  expect(fredSelection(evidence, "RSAFS", [2])).toBeUndefined();
  if (evidence.metadata.status === "known")
    expect(fredSource(evidence.metadata.value)?.symbol).toEqual("RSAFS,RPI");
});
it("withholds other providers, damaged field sets and duplicate indices", () => {
  for (const patch of [
    { provider: "fmp" },
    { dataset: "foreign" },
    { effective_query: { symbol: "RPI" } },
    { fields: {} },
  ])
    expect(fredSelection(fixture(patch), "RSAFS", [0])).toBeUndefined();
  expect(fredSelection(fixture(), "RSAFS", [0, 0])).toBeUndefined();
});

const fetchSeries = vi.hoisted(() => vi.fn());
vi.mock("~/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/api")>()),
  currentSessionFetch: () => ({ fetch: fetchSeries, isCurrent: () => true }),
}));
it("accepts a new edition only when the effective query matches the saved recipe", async () => {
  const saved = {
    widget: FRED_WIDGET,
    symbol: "RSAFS,RPI",
    frequency: "m",
    transform: "pch",
    start: "2025-01-01",
    end: "2026-02-01",
    cutoff: "2026-02-28T00:00:00Z",
  } as const;
  const query = {
    ...metadata.effective_query,
    frequency: "m",
    transform: "pch",
    start_date: saved.start,
    end_date: saved.end,
  };
  const request = (change: object) => {
    const reply = fixture({
      effective_query: { ...query, ...change },
      fields: {
        RSAFS: { ...field, requested_transform: "pch", aggregation: "eop" },
        RPI: { ...field, requested_transform: "pch", aggregation: "eop" },
      },
    });
    fetchSeries.mockResolvedValueOnce(Response.json(reply.originalResponse));
    return acquire(saved, new AbortController().signal);
  };
  await expect(request({})).resolves.toMatchObject({
    acquiredAt: metadata.retrieved_at,
  });
  for (const change of [
    { transform: "lin" },
    { frequency: "a" },
    { aggregation_method: "sum" },
    { limit: 4 },
    { start_date: null },
    { end_date: "2026-01-01" },
  ])
    await expect(request(change)).rejects.toThrow();
});
