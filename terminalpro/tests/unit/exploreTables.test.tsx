import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NativeActions } from "~/components/General/Table/AgGridTable";
import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import type { SourceRow } from "~/lib/exploration/selection";
import { useAppStore } from "~/lib/state/app";
import { nativeGallery, nativeIncome } from "./exploration/nativeFixtures";

const state = vi.hoisted(() => ({
  field: "TEST",
  raw: [] as SourceRow[],
  nodes: [] as {
    sourceRowIndex: number;
    data: Record<string, unknown>;
    isSelected: () => boolean;
  }[],
  saved: undefined as unknown,
}));
vi.mock("~/components/General/Table/hooks", async (original) => ({
  ...(await original<object>()),
  useAgGridContext: () => ({ gridRef: { current: { api } } }),
}));
vi.mock("~/components/General/Table/Chart/ExploreEntry", () => ({
  useReopenSource: () => state.saved,
}));
vi.mock("~/components/General/Table/Chart/SpecialistEntry", () => ({
  SpecialistEntry: (props: { rows: SourceRow[] }) => {
    state.raw = props.rows;
    return <output>{JSON.stringify(props)}</output>;
  },
}));
const api = {
  isDestroyed: () => false,
  getFocusedCell: () => ({ column: { getColId: () => state.field } }),
  getSelectedNodes: () => state.nodes.filter((n) => n.isSelected()),
  forEachNodeAfterFilterAndSort: (
    visit: (node: (typeof state.nodes)[number]) => void,
  ) => state.nodes.forEach(visit),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.saved = undefined;
  state.raw = [];
  useAppStore.setState({ items: {} });
});
function bind(
  evidence: FinancialEvidence,
  widget: string,
  field: string,
  indices: number[],
  selected?: number,
) {
  state.field = field;
  state.nodes = indices.map((i) => ({
    sourceRowIndex: i,
    data: evidence.originalRows[i],
    isSelected: () => i === selected,
  }));
  return render(
    <NativeActions evidence={evidence} widget={widget} pane={{ current: null }} />,
  );
}
it("opens only the filtered historical observations with their frozen edition", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  useAppStore.setState({
    items: {
      live: {
        data: {
          name: "Research",
          widgets: [
            {
              id: "price",
              widgetId: "equity_price_historical_fmp_obb",
              innerTab: "prices",
              storage: { params: { symbol: "TEST" } },
            },
          ],
        },
      },
    },
  } as unknown as Partial<ReturnType<typeof useAppStore.getState>>);
  bind(nativeGallery, "qopenbb_gallery_line", "TEST", [1]);
  const view = JSON.parse(screen.getByRole("status").textContent!);
  expect(view.rows).toHaveLength(1);
  expect(view.rows[0]).toMatchObject({
    amount: "12",
    ref: {
      period: "2025-01-03",
      instrument: "TEST",
      unit: "USD/share",
      revision: "fmp-historical-2025-01-v1",
    },
  });
  expect(view.source.edition).toBe("historical");
  const link = screen.getByRole("link", { name: /Start live investigation/ });
  expect(link.getAttribute("href")).toBe("/app/live?tab=prices&price=price");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(fetch).not.toHaveBeenCalled();
});
it.each([
  "revenue",
  "net_income",
])("opens the focused %s for the exact starter listing", (field) => {
  const evidence = structuredClone(nativeIncome);
  if (evidence.metadata.status === "known")
    Object.assign(evidence.metadata.value, {
      fields: Object.fromEntries(
        ["revenue", "net_income"].map((name) => [
          name,
          { unit: "currency", scale: 1, currency_field: "reported_currency" },
        ]),
      ),
    });
  bind(evidence, "equity_fundamental_income_fmp_obb", field, [0], 0);
  const rows = JSON.parse(screen.getByRole("status").textContent!).rows as SourceRow[];
  expect(rows.map((r) => r.ref.field)).toEqual([
    field,
    field === "revenue" ? "net_income" : "revenue",
  ]);
  expect(rows[0]).toMatchObject({
    ref: {
      field,
      instrument: "TEST",
      basis: "annual",
      currency: "USD",
      period: "2024-12-31",
    },
  });
});
it("rejects a stale grid row even when its source position is unchanged", () => {
  const view = bind(nativeGallery, "qopenbb_gallery_line", "TEST", [1]);
  state.nodes[0].data = { ...state.nodes[0].data, TEST: 500 };
  view.rerender(
    <NativeActions
      evidence={nativeGallery}
      widget="qopenbb_gallery_line"
      pane={{ current: null }}
    />,
  );
  expect(screen.getByText(/Explore unavailable/)).toBeTruthy();
});
it("restores a saved historical field and date range from fixed evidence", () => {
  state.saved = {
    widget: "qopenbb_gallery_line",
    edition: "historical",
    symbol: "TEST",
    field: "TEST",
    start: "2025-01-03",
    end: "2025-01-03",
  };
  bind(nativeGallery, "qopenbb_gallery_line", "unrelated", []);
  const view = JSON.parse(screen.getByRole("status").textContent!);
  expect(view.savedTarget).toBe(true);
  expect(view.rows.map((r: SourceRow) => r.ref.period)).toEqual(["2025-01-03"]);
});
it("keeps raw amounts when a requested annual period does not verify flow coverage", () => {
  const evidence = structuredClone(nativeIncome);
  if (evidence.metadata.status !== "known") throw new Error("Missing test metadata");
  const meta = evidence.metadata.value;
  Object.assign(meta.statement_provenance!.rows[0], {
    flow_coverage: "unknown",
    requested_frequency: "annual",
  });
  Object.assign(meta, {
    fields: {
      revenue: { unit: "currency", scale: 1, currency_field: "reported_currency" },
    },
  });
  bind(evidence, "equity_fundamental_income_fmp_obb", "revenue", [0]);
  const { rows, title } = JSON.parse(screen.getByRole("status").textContent!);
  expect(rows[0].ref.basis).toBe("annual requested · flow coverage unknown");
  expect(state.raw[0].ref).not.toHaveProperty("frequency");
  expect(title).toContain("flow coverage unknown");
});
it.each([
  ["fundamental/balance", "total_current_assets", "currency"],
  ["fundamental/cash", "operating_cash_flow", "currency"],
  ["price/historical", "close", "currency/share"],
  ["historical_market_cap", "market_cap", "currency"],
])("keeps the installed %s chart on its own source field", (route, field, unit) => {
  const evidence = structuredClone(nativeIncome);
  if (evidence.metadata.status !== "known") throw new Error("Missing test metadata");
  const meta = evidence.metadata.value;
  const daily = !route.startsWith("fundamental");
  const widget = `equity_${route.replace("/", "_")}_fmp_obb`;
  Object.assign(meta, {
    dataset: `equity/${route}`,
    fields: {
      [field]: {
        unit,
        scale: 1,
        observation_date_field: daily ? "date" : "period_ending",
        currency_field: daily ? null : "reported_currency",
      },
    },
  });
  if (daily)
    Object.assign(evidence.originalRows[0], {
      date: "2024-12-31",
      period_ending: undefined,
    });
  Object.assign(evidence.originalRows[0], { [field]: 15 });
  bind(evidence, widget, field, [0]);
  expect(state.raw[0]?.ref).toMatchObject({
    instrument: "TEST",
    dataset: meta.dataset,
    field,
    unit,
    currency: daily ? null : "USD",
  });
  cleanup();
  meta.dataset = "equity/wrong";
  bind(evidence, widget, field, [0]);
  expect(screen.getByText(/Explore unavailable/)).toBeTruthy();
});
it("prefers an immediately visible live chart for the same instrument", () => {
  const target = (y: number, symbol = "TEST") => ({
    data: {
      widgets: [
        {
          id: "p",
          widgetId: "equity_price_historical_fmp_obb",
          innerTab: "price",
          storage: { params: { symbol } },
        },
      ],
      gridLayout: { price: [{ i: "p", y }] },
    },
  });
  useAppStore.setState({
    items: { deep: target(46), other: target(0, "OTHER"), starter: target(2) },
  } as unknown as Partial<ReturnType<typeof useAppStore.getState>>);
  bind(nativeGallery, "qopenbb_gallery_line", "TEST", [1]);
  expect(screen.getByRole("link").getAttribute("href")).toBe(
    "/app/starter?tab=price&price=p",
  );
});
