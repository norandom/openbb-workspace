type ObservationRef = Readonly<{
  source: string;
  dataset: string;
  field: string;
  instrument: string;
  period: string;
  basis: string;
  unit: string;
  currency: string | null;
  scale: string;
  revision: string;
  rowId: string;
}>;

type FixtureRow = Readonly<{
  ref: ObservationRef;
  amount: string;
  sourceLink: string;
}>;

type MarkBinding = Readonly<{
  markId: string;
  refs: readonly [ObservationRef, ...ObservationRef[]];
  method: Readonly<{ id: string; digest: string }> | null;
}>;

type Action =
  | { kind: "inspect"; revision: string; markId: string }
  | { kind: "filter"; revision: string; rowIds: readonly string[] }
  | { kind: "follow"; widgetId: string; revision: string }
  | { kind: "reset" | "back" | "close" };

type ReturnTarget = Readonly<{
  app: string;
  tab: string;
  widget: string;
  activeRow: string;
  viewport: Readonly<{ start: string; end: string }>;
  scroll: number;
  focusKey: string;
}>;

// Fixtures describe accepted projection inputs. Later tests can clone them before mutating.
function freezeFixture<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeFixture);
    Object.freeze(value);
  }
  return value;
}

function row(
  series: Omit<ObservationRef, "rowId" | "period">,
  rowId: string,
  period: string,
  amount: string,
): FixtureRow {
  return {
    ref: { ...series, rowId, period },
    amount,
    sourceLink: `https://source.example/${series.dataset}/${encodeURIComponent(rowId)}`,
  };
}

export function validateFixtureRows(
  rows: readonly FixtureRow[],
  expectedRevision: string,
): "ready" | "duplicate-row" | "wrong-edition" {
  const identities = new Set<string>();
  for (const { ref } of rows) {
    if (ref.revision !== expectedRevision) return "wrong-edition";
    if (identities.has(ref.rowId)) return "duplicate-row";
    identities.add(ref.rowId);
  }
  return "ready";
}

const yieldSeries = {
  source: "fred",
  dataset: "FredSeries",
  field: "value",
  instrument: "DFII10",
  basis: "real-yield",
  unit: "percent",
  currency: null,
  scale: "1",
  revision: "synthetic-fred-1",
} as const;

const beforeLeapDay = row(yieldSeries, "yield:0228", "2024-02-28", "1.820");
const leapDay = row(yieldSeries, "yield:0229", "2024-02-29", "1.840");
const sameDateRow = row(yieldSeries, "yield:0229-alt", "2024-02-29", "1.850");
const afterGap = row(yieldSeries, "yield:0304", "2024-03-04", "1.810");
const dated = {
  revision: yieldSeries.revision,
  frequency: "daily",
  rows: [beforeLeapDay, leapDay, sameDateRow, afterGap],
  duplicateRows: [beforeLeapDay, leapDay, leapDay, afterGap],
  wrongEditionRows: [
    beforeLeapDay,
    { ...leapDay, ref: { ...leapDay.ref, revision: "synthetic-fred-2" } },
    sameDateRow,
    afterGap,
  ],
  expectedSelectedRowIds: ["yield:0229", "yield:0229-alt"],
  gap: { period: "2024-03-01", amount: null },
} as const;

const goldSeries = {
  source: "fmp",
  dataset: "EquityHistorical",
  field: "close",
  instrument: "GLD",
  basis: "split-adjusted",
  unit: "currency-per-share",
  currency: "USD",
  scale: "1",
  revision: "synthetic-fmp-1",
} as const;
const paired = {
  frequency: "daily",
  transformation: "none",
  left: [beforeLeapDay, leapDay, afterGap],
  right: [
    row(goldSeries, "gold:0228", "2024-02-28", "188.250"),
    row(goldSeries, "gold:0301", "2024-03-01", "190.010"),
    row(goldSeries, "gold:0304", "2024-03-04", "191.000"),
  ],
  expected: {
    alignment: "exact-date",
    pairs: [
      { period: "2024-02-28", rowIds: ["yield:0228", "gold:0228"] },
      { period: "2024-03-04", rowIds: ["yield:0304", "gold:0304"] },
    ],
    leftOnlyDates: ["2024-02-29"],
    rightOnlyDates: ["2024-03-01"],
    scale: "separate",
  },
} as const;

const fiscalSeries = {
  source: "annual-review",
  dataset: "AnnualReview",
  field: "free_cash_flow",
  instrument: "TEST",
  basis: "reported",
  unit: "currency",
  currency: "EUR",
  scale: "1000000",
  revision: "synthetic-fiscal-1",
} as const;
const fiscal = {
  rows: [
    row(fiscalSeries, "annual:2023", "FY2023", "-120.00"),
    row(fiscalSeries, "annual:2024", "FY2024", "28.50"),
    row({ ...fiscalSeries, basis: "forecast" }, "annual:2025", "FY2025", "36.00"),
  ],
  expectedSelectedRowIds: ["annual:2023", "annual:2024"],
  forecastStarts: "FY2025",
  axis: "category",
} as const;

const historicalSeries = { ...goldSeries, revision: "synthetic-gallery-2025-01-v1" };
const historical = {
  revision: historicalSeries.revision,
  label: "Historical",
  rows: [
    row(historicalSeries, "gallery:0102", "2025-01-02", "245.50"),
    row(historicalSeries, "gallery:0103", "2025-01-03", "244.10"),
  ],
  expectedSelectedRowIds: ["gallery:0102"],
  liveAcquisition: "explicit-only",
} as const;

function returnTarget(
  app: string,
  tab: string,
  widget: string,
  activeRow: string,
  viewport: ReturnTarget["viewport"],
): ReturnTarget {
  return {
    app,
    tab,
    widget,
    activeRow,
    viewport,
    scroll: 180,
    focusKey: `source-row:${activeRow}`,
  };
}

const dateRange = { start: "2024-02-28", end: "2024-03-04" } as const;
const fiscalRange = { start: "FY2023", end: "FY2024" } as const;
const cutoff = {
  timestamp: "2024-03-04T17:00:00-05:00",
  zone: "America/New_York",
} as const;
const viewRevision = "synthetic-view-1";
const inspect = {
  markId: "mark:yield:0229",
  refs: [leapDay.ref, sameDateRow.ref],
  method: null,
} as const satisfies MarkBinding;

const handoff = {
  opening: {
    selectedRowIds: dated.expectedSelectedRowIds,
    benchmark: goldSeries.instrument,
    dates: dateRange,
    cutoff,
    sourceRevision: yieldSeries.revision,
    viewRevision,
    source: yieldSeries,
    adjustmentBasis: yieldSeries.basis,
    filters: [{ field: "period", operator: "equals", value: "2024-02-29" }],
  },
  inspect,
  actions: {
    inspect: { kind: "inspect", revision: viewRevision, markId: inspect.markId },
    filter: {
      kind: "filter",
      revision: viewRevision,
      rowIds: dated.expectedSelectedRowIds,
    },
    follow: {
      kind: "follow",
      widgetId: "economy_fred_series_fred_obb",
      revision: viewRevision,
    },
    lateInspect: {
      kind: "inspect",
      revision: "synthetic-view-0",
      markId: inspect.markId,
    },
    reset: { kind: "reset" },
    back: { kind: "back" },
    close: { kind: "close" },
  } as const satisfies Record<string, Action>,
  expected: {
    lateInspect: "rejected",
    afterSelectedRowsExcluded: {
      viewRevision: "synthetic-view-2",
      inspector: null,
      excluded: 2,
    },
  },
  returnTargets: {
    monitor: returnTarget(
      "Market Monitor",
      "01-macro",
      "qopenbb_market_monitor",
      "yield:0229",
      dateRange,
    ),
    annual: returnTarget(
      "Annual Review",
      "Review",
      "sap_annual_review",
      "annual:2024",
      fiscalRange,
    ),
    starter: returnTarget(
      "QOpenBB starter",
      "Data",
      "equity_fundamental_income_fmp_obb",
      "starter:2024",
      fiscalRange,
    ),
    fred: returnTarget(
      "FRED",
      "Search",
      "economy_fred_series_fred_obb",
      "yield:0229",
      dateRange,
    ),
    research: returnTarget(
      "Company Research",
      "Research",
      "company_research",
      "peer:20240304",
      dateRange,
    ),
    events: returnTarget(
      "Events and Documents",
      "Research",
      "events_documents_story",
      "event:20250730",
      { start: "2025-07-30", end: "2025-07-30" },
    ),
    gallery: returnTarget(
      "QOpenBB Historical Chart Gallery - January 2025",
      "Overview",
      "qopenbb_gallery_line",
      "gallery:0102",
      { start: "2025-01-02", end: "2025-01-03" },
    ),
  },
} as const;

const permittedRead = {
  subject: "synthetic-analyst",
  monitorScope: "a".repeat(64),
  grantGeneration: 1,
  authorized: true,
  provider: yieldSeries.source,
  dataset: yieldSeries.dataset,
  instrument: yieldSeries.instrument,
  field: yieldSeries.field,
  basis: yieldSeries.basis,
  currency: yieldSeries.currency,
  adjustment: "none",
  dates: dateRange,
  cutoff,
  frequency: "daily",
  transformation: "none",
  calendar: "synthetic-fred-calendar-v1",
  method: "synthetic-method-v1",
  guideRevision: "synthetic-guide-v1",
  sourceRevision: yieldSeries.revision,
} as const;

const scope = {
  baseline: permittedRead,
  changedLogin: { ...permittedRead, monitorScope: "b".repeat(64) },
  missingScope: { ...permittedRead, monitorScope: null },
  changedGrant: { ...permittedRead, grantGeneration: 2, authorized: false },
  changedRevision: { ...permittedRead, sourceRevision: "synthetic-fred-2" },
  expected: {
    sameLogin: "reuse",
    changedLogin: "acquire",
    missingScope: "uncached",
    changedGrant: "denied",
    changedRevision: "acquire",
  },
} as const;

const news = {
  listing: {
    widget: "news_company_fmp_obb",
    requested: { symbol: "GLD", date: "2024-03-05", cutoff, page: 0 },
    limits: { days: 31, items: 10 },
    expectedQuery: {
      symbol: "GLD",
      start_date: "2024-02-03",
      end_date: "2024-03-04",
      page: 0,
      limit: 10,
    },
  },
  macro: {
    instrument: "DFII10",
    qualifiedTopic: null,
    withProxy: {
      label: "Related listing",
      symbol: "GLD",
      relationship: "Analyst-selected gold fund",
    },
    changedProxy: {
      label: "Related listing",
      symbol: "IAU",
      relationship: "Analyst-selected gold fund",
    },
    removedProxy: "unavailable",
  },
  denied: {
    symbol: "GLD",
    authorized: false,
    expected: "denied",
    financialPanel: "ready",
  },
} as const;

export const explorationFixtures = freezeFixture({
  dated,
  fiscal,
  paired,
  historical,
  handoff,
  scope,
  news,
});
