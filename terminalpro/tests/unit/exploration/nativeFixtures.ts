import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";

const period = "2024-12-31";
export const nativeIncome = Object.freeze({
  contextKey: "test-income",
  rowsStatus: "known",
  acquiredAt: "2025-02-01T10:00:00Z",
  originalRows: [
    {
      period_ending: period,
      reported_currency: "USD",
      symbol: "TEST",
      revenue: 10,
      net_income: -1,
    },
  ],
  metadata: {
    status: "known",
    value: {
      provider: "fmp",
      dataset: "equity/fundamental/income",
      effective_query: { symbol: "TEST" },
      retrieved_at: "2025-02-01T10:00:00Z",
      statement_provenance: {
        rows: [
          {
            row_index: 0,
            source_ordinal: 1,
            period_end: period,
            flow_coverage: "annual",
          },
        ],
      },
    },
  },
}) as unknown as FinancialEvidence;
export const nativeGallery = Object.freeze({
  contextKey: "test-gallery",
  metadata: { status: "unknown", reason: "absent", raw: null },
  rowsStatus: "known",
  acquiredAt: null,
  originalRows: [
    { date: "2025-01-02", TEST: 11 },
    { date: "2025-01-03", TEST: 12 },
  ],
  originalResponse: {
    metadata: {
      id: "january-prices",
      observationStart: "2025-01-02",
      observationEnd: "2025-01-03",
      sourceIds: ["fmp-prices-TEST"],
      columns: [{ field: "TEST", unit: "USD/share", type: "number" }],
      transformation:
        "Chronological provider close; trading dates retained; no forward fill.",
    },
  },
}) as unknown as FinancialEvidence;
