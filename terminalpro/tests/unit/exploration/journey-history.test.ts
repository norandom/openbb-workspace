import { expect, it } from "vitest";
import {
  activeStep,
  breadcrumbs,
  childrenOf,
  createHistory,
  historyReducer,
} from "../../../src/lib/exploration/journey/history";
import type {
  DestinationId,
  Selection,
  Snapshot,
} from "../../../src/lib/exploration/journey/types";

const listing = {
  kind: "listing",
  provider: "fmp",
  symbol: "MSFT",
  venue: "NASDAQ",
  listingId: "fmp:NASDAQ:MSFT",
} as const;
const window = { start: "2024-06-30", end: "2025-06-30" };
const revenue = {
  source: "FMP",
  dataset: "income",
  instrument: listing.listingId,
  field: "revenue",
  period: window.end,
  basis: "annual",
  unit: "currency",
  currency: "USD",
  scale: "1",
  revision: "fiscal-v1",
  rowId: "msft-2025-revenue",
};
const stamp = {
  source: "FMP",
  dataset: "income",
  revision: revenue.revision,
  coverage: window,
  cutoff: null,
  availableAsOf: null,
  rows: [revenue],
};
const selection = {
  origin: "mark",
  subject: listing,
  field: "revenue",
  period: window,
  stamp,
  rows: [revenue],
  inputs: { period: "annual" },
} satisfies Selection;
const initial = {
  chart: null,
  axes: { x: null, y: [] },
  filters: [],
  selectedKeys: [],
  comparison: null,
  window,
  scroll: { top: 0, left: 0 },
  focus: { kind: "heading" },
} satisfies Snapshot;
const edited = {
  chart: "groupedColumn",
  axes: { x: "period", y: ["revenue"] },
  comparison: { ...listing, symbol: "AAPL", listingId: "fmp:NASDAQ:AAPL" },
  filters: [
    {
      column: "period",
      model: { filterType: "text", type: "equals", filter: window.end },
    },
  ],
  selectedKeys: [revenue.rowId],
  window: { start: window.end, end: window.end },
  scroll: { top: 125, left: 14 },
  focus: { kind: "mark", key: revenue.rowId },
} satisfies Snapshot;
function step(id: string, destination: DestinationId) {
  return { id, destination, selection, stamp, snapshot: initial };
}
const origin = {
  ...step("equities", "qopenbb_market_monitor"),
  selection: {
    ...selection,
    origin: "watchlist-row",
    field: "close",
  } satisfies Selection,
};
const income = step("income", "equity_fundamental_income_fmp_obb");
const chart = step("revenue", "research-chart");
const evidence = step("evidence", "dated-evidence");
const ratioRow = {
  ...revenue,
  dataset: "ratios",
  field: "netProfitMargin",
  unit: "ratio",
  currency: null,
  rowId: "msft-2025-margin",
};
const ratioStamp = { ...stamp, dataset: "ratios", rows: [ratioRow] };
const ratios = {
  ...step("ratios", "equity_fundamental_ratios_fmp_obb"),
  selection: {
    ...selection,
    origin: "table-row",
    field: ratioRow.field,
    rows: [ratioRow],
    stamp: ratioStamp,
  } satisfies Selection,
  stamp: ratioStamp,
};

it("restores the edited revenue chart and dated evidence after branching to Ratios", () => {
  const root = createHistory(origin);
  const statement = historyReducer(root, {
    type: "open",
    child: income,
    snapshot: initial,
  });
  const plotted = historyReducer(statement, {
    type: "open",
    child: chart,
    snapshot: initial,
  });
  const inspected = historyReducer(plotted, {
    type: "open",
    child: evidence,
    snapshot: edited,
  });
  expect(breadcrumbs(inspected).map((s) => s.id)).toEqual([
    "equities",
    "income",
    "revenue",
    "evidence",
  ]);
  const back = historyReducer(inspected, {
    type: "breadcrumb",
    id: "income",
    snapshot: initial,
  });
  expect(activeStep(back).id).toBe("income");
  const branched = historyReducer(back, {
    type: "open",
    child: ratios,
    snapshot: initial,
  });
  expect(childrenOf(branched, "income").map((s) => [s.id, s.destination])).toEqual([
    ["revenue", chart.destination],
    ["ratios", ratios.destination],
  ]);
  const parked = historyReducer(branched, { type: "back", snapshot: initial });
  expect(
    activeStep(historyReducer(parked, { type: "forward", snapshot: initial })).id,
  ).toBe("ratios");
  const restored = historyReducer(branched, {
    type: "sibling",
    id: "revenue",
    snapshot: initial,
  });
  expect(activeStep(restored)).toMatchObject({
    ...chart,
    snapshot: edited,
    parentId: "income",
    preferredChildId: "evidence",
  });
  expect(restored.steps.get("income")?.preferredChildId).toBe("revenue");
  expect(
    activeStep(historyReducer(restored, { type: "forward", snapshot: edited })).id,
  ).toBe("evidence");
  expect(restored.steps.size).toBe(5);
  expect(activeStep(plotted).snapshot).toEqual(initial);
  expect(branched.steps.get("income")?.preferredChildId).toBe("ratios");
});

it("owns its opening selection, evidence and editor snapshots across subsequent source edits", () => {
  const external = structuredClone(chart);
  const root = createHistory(external);
  const editor = structuredClone(edited);
  const child = structuredClone(evidence);
  const parked = historyReducer(root, {
    type: "open",
    child,
    snapshot: editor,
  });
  Object.assign(external.selection.subject, {
    symbol: "AAPL",
    listingId: "fmp:NASDAQ:AAPL",
  });
  external.selection.rows[0].currency = "GBP";
  child.stamp.rows[0].revision = "replacement";
  editor.filters[0].model.filter = "2024-06-30";
  editor.axes.y.push("cost");
  expect(activeStep(parked).stamp).toEqual(stamp);
  expect(
    activeStep(historyReducer(parked, { type: "back", snapshot: initial })),
  ).toMatchObject({
    selection,
    stamp,
    snapshot: edited,
  });
});

it("preserves the current tree on unavailable routes or a duplicate ID", () => {
  const root = createHistory(origin);
  expect(historyReducer(root, { type: "back", snapshot: edited })).toBe(root);
  expect(historyReducer(root, { type: "forward", snapshot: edited })).toBe(root);
  const child = historyReducer(root, {
    type: "open",
    child: income,
    snapshot: initial,
  });
  expect(historyReducer(child, { type: "open", child: origin, snapshot: edited })).toBe(
    child,
  );
  expect(
    historyReducer(child, {
      type: "sibling",
      id: "equities",
      snapshot: edited,
    }),
  ).toBe(child);
  expect(
    historyReducer(root, {
      type: "breadcrumb",
      id: "income",
      snapshot: edited,
    }),
  ).toBe(root);
});

it("captures in place and chooses a parked child directly from its parent", () => {
  const root = createHistory(income);
  const plotted = historyReducer(root, {
    type: "open",
    child: chart,
    snapshot: initial,
  });
  const captured = historyReducer(plotted, {
    type: "capture",
    snapshot: edited,
  });
  expect(activeStep(captured)).toMatchObject({
    id: chart.id,
    snapshot: edited,
  });
  expect(activeStep(plotted).snapshot).toEqual(initial);
  const back = historyReducer(captured, { type: "back", snapshot: edited });
  const branched = historyReducer(back, {
    type: "open",
    child: ratios,
    snapshot: initial,
  });
  const parent = historyReducer(branched, { type: "back", snapshot: initial });
  expect(
    activeStep(
      historyReducer(parent, {
        type: "child",
        id: chart.id,
        snapshot: initial,
      }),
    ),
  ).toMatchObject({
    id: chart.id,
    snapshot: edited,
  });
});
