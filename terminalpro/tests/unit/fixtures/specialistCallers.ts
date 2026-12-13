import { parseFinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { projectCalendar } from "~/lib/eventsDocuments/calendar";
export const digest = "a".repeat(64);
export const day = "2024-06-30";
export const cutoff = "2024-08-01T10:00:00Z";
export const line = {
  id: "net_income",
  label: "Net income",
  points: [
    {
      year: 2024,
      field: "netIncome",
      provider: -2,
      report: -3,
      page: 45,
      url: "https://www.microsoft.com/report.pdf",
      delta: 1,
    },
  ],
};
export const archive = {
  issuer: "listing:msft",
  symbol: "MSFT",
  unit: "USD m",
  digest,
  frozen: cutoff,
  periodEnds: [day],
};
export const live = {
  symbol: "MSFT",
  name: "Microsoft",
  observedAt: cutoff,
  periodEnds: [day],
};
export const liveLine = {
  id: "free_cash_flow",
  label: "Free cash flow",
  points: [
    {
      periodEnd: day,
      provider: -2.01,
      exact: "-2.0100",
      currency: "USD",
      field: "free_cash_flow",
      source: "/api/v1/equity/fundamental/cash",
    },
  ],
} as const;

export const group = {
  type: "param",
  groupById: "symbol",
  value: "AAPL",
  id: "group",
  name: "Symbol",
  color: "red",
} as const;
export const source = {
  sourceKey: '["data","https://example.test/data"]',
  searchEndpoint: "https://example.test/data/api/v1/equity/search",
  requestInit: {},
};
export const projection = (vintage?: string) => {
  const original = {
    symbol: "MSFT",
    report_date: day,
    eps_actual: -2,
    eps_consensus: -1.5,
    published_at: "2024-07-20T13:00:00Z",
    estimate_vintage: vintage,
    release_url: "https://example.test/release",
  };
  const evidence = parseFinancialEvidence("test", {
    results: [original],
    extra: {
      results_metadata: {
        __qopenbb_financial__: {
          schema_version: 1,
          provider: "fmp",
          dataset: "fmp_calendar_earnings",
          source: {},
          retrieved_at: cutoff,
          effective_query: { symbol: "MSFT" },
          bounds: {
            requested_limit: 250,
            effective_limit: 250,
            returned_count: 1,
            truncated: null,
            completeness: "unknown",
          },
          fields: {
            eps_consensus: {
              definition: "Consensus EPS",
              unit: "currency_per_share",
              scale: 1,
              currency: "USD",
            },
            eps_actual: {
              definition: "Reported earnings per share",
              unit: "currency_per_share",
              scale: 1,
              currency: "USD",
            },
          },
        },
      },
    },
  });
  if (evidence.metadata.status !== "known") throw new Error("Unresolved fixture");
  return projectCalendar(
    {
      status: "success",
      httpStatus: 200,
      providerRetrievedAt: cutoff,
      tokens: { 0: { eps_actual: "-2", eps_consensus: "-1.50" } },
      evidence: { ...evidence, metadata: evidence.metadata },
      scope: {
        generation: 1,
        provider: "fmp",
        dataset: "fmp_calendar_earnings",
        route: "/api/v1/equity/calendar/earnings",
        query: {
          slot: "calendar",
          parameters: {
            provider: "fmp",
            symbol: "MSFT",
            start_date: day,
            end_date: day,
          },
        },
      },
    },
    "MSFT",
  );
};
