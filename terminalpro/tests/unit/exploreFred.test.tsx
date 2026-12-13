import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { AllCommunityModule, type GridApi, ModuleRegistry } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FredActions } from "~/components/General/Table/AgGridTable";
import type { ExploreFrame } from "~/components/General/Table/Chart/ExploreEntry";
import { parseFinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { explorationFixtures } from "./exploration/fixtures";

const runtime = vi.hoisted(() => ({
  gridRef: { current: null as { api: GridApi } | null },
  saved: undefined as unknown,
  error: undefined as string | undefined,
  returnTo: undefined as (() => void) | undefined,
}));
vi.mock("~/components/General/Table/hooks", async (original) => ({
  ...(await original<object>()),
  useAgGridContext: () => ({
    gridRef: runtime.gridRef,
    gridState: { gridReady: true },
  }),
}));
vi.mock("~/components/General/Table/fredExploration", async (original) => ({
  ...(await original<object>()),
  useFredAcquisition: (_saved: unknown, lifecycle: { evidence: unknown }) => ({
    evidence: lifecycle.evidence,
    research: { signal: new AbortController().signal },
    error: runtime.error,
  }),
}));
vi.mock("~/components/General/Table/Chart/ExploreEntry", () => ({
  useReopenSource: () => runtime.saved,
  ExploreEntry: ({
    frame,
    captureReturn,
  }: {
    frame: ExploreFrame;
    captureReturn: () => () => void;
  }) => (
    <>
      <button
        onClick={() => {
          runtime.returnTo = captureReturn();
        }}
      >
        Explore
      </button>
      <output>
        {JSON.stringify({
          rows: frame.selection.rows,
          excluded: frame.selection.excluded,
          cutoff: frame.cutoff,
        })}
      </output>
    </>
  ),
}));
ModuleRegistry.registerModules([AllCommunityModule]);
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;
afterEach(() => {
  cleanup();
  runtime.gridRef.current = null;
  runtime.saved = undefined;
  runtime.error = undefined;
});

const rows = explorationFixtures.dated.rows
  .filter((_, n) => n !== 2)
  .map(({ ref, amount }, i) => ({ date: ref.period, DFII10: amount, PCE: String(i) }));
const fields = Object.fromEntries(
  ["DFII10", "PCE"].map((key) => [
    key,
    {
      definition: key,
      unit: "percent",
      source: "fred",
      effective_frequency: "Daily",
      requested_transform: "pch",
    },
  ]),
);
const meta = {
  schema_version: 1,
  dataset: "economy.fred_series",
  provider: "fred",
  source: { endpoint: "series/observations" },
  retrieved_at: "2024-03-05T00:00:00Z",
  bounds: { returned_count: rows.length },
  effective_query: { symbol: "DFII10,PCE", transform: "pch" },
  fields,
};
const evidence = parseFinancialEvidence("fred", {
  results: rows,
  extra: {
    results_metadata: {
      __qopenbb_financial__: meta,
      PCE: { institution: "Supplied institution" },
    },
  },
});
function Harness({ supplied = evidence } = {}) {
  const [api, ready] = useState<GridApi>();
  return (
    <section>
      <AgGridReact
        rowData={rows}
        columnDefs={[
          { field: "date", filter: "agTextColumnFilter" },
          { field: "DFII10" },
          { field: "PCE" },
        ]}
        animateRows={false}
        rowSelection={{ mode: "multiRow" }}
        onGridReady={(event) => {
          runtime.gridRef.current = { api: event.api };
          ready(event.api);
        }}
      />
      {api && (
        <FredActions
          lifecycle={{ status: "success", contextKey: "fred", evidence: supplied }}
          pane={{ current: document.body }}
        />
      )}
    </section>
  );
}
const projection = () => JSON.parse(screen.getByRole("status").textContent!);
it("carries native filtered and selected rows, chosen field, attribution, transformation and focused return", async () => {
  const before = structuredClone(rows);
  render(<Harness />);
  await screen.findByText("Explore");
  const api = runtime.gridRef.current!.api;
  await act(async () => {
    await api.setColumnFilterModel("date", {
      filterType: "text",
      type: "startsWith",
      filter: "2024-02",
    });
    api.onFilterChanged();
  });
  await waitFor(() => expect(projection().rows).toHaveLength(4));
  act(() => {
    api.getDisplayedRowAtIndex(1)!.setSelected(true);
    api.setFocusedCell(1, "PCE");
  });
  await waitFor(() =>
    expect(
      projection().rows.map((r: { ref: { field: string } }) => r.ref.field),
    ).toEqual(["PCE", "DFII10"]),
  );
  const result = projection();
  expect(result.rows[0]).toMatchObject({
    amount: "1",
    ref: {
      period: "2024-02-29",
      institution: "Supplied institution",
      frequency: "Daily",
      basis: "pch",
      unit: "percent",
    },
  });
  expect(result.rows[1]).toMatchObject({
    amount: explorationFixtures.dated.rows[1].amount,
    ref: { institution: "Board of Governors of the Federal Reserve System (US)" },
  });
  expect(result.excluded).toBe(4);
  expect(result.cutoff).toBe(meta.retrieved_at);
  act(() => {
    screen.getByRole("button", { name: "Explore" }).click();
    api.clearFocusedCell();
    runtime.returnTo!();
  });
  expect(api.getFocusedCell()?.column.getColId()).toBe("PCE");
  expect(api.getFocusedCell()?.rowIndex).toBe(1);
  expect(rows).toEqual(before);
  expect(api.getFilterModel()).toHaveProperty("date");
});
it("disables exploration when no visible observations remain and restores it when filters clear", async () => {
  render(<Harness />);
  await screen.findByRole("status");
  const api = runtime.gridRef.current!.api;
  await act(async () => {
    await api.setColumnFilterModel("date", {
      filterType: "text",
      type: "equals",
      filter: "2024-03-01",
    });
    api.onFilterChanged();
  });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Explore" })).toBeDisabled(),
  );
  expect(screen.queryByRole("status")).toBeNull();
  act(() => api.setFilterModel(null));
  await waitFor(() => expect(projection().rows).toHaveLength(6));
});
it("reopens the saved acquisition independently of current table filters", async () => {
  runtime.saved = {
    widget: "economy_fred_series_fred_obb",
    symbol: "DFII10,PCE",
    cutoff: meta.retrieved_at,
    start: null,
    end: null,
  };
  render(<Harness />);
  await screen.findByRole("status");
  const api = runtime.gridRef.current!.api;
  await act(async () => {
    await api.setColumnFilterModel("date", {
      filterType: "text",
      type: "equals",
      filter: "2024-03-01",
    });
    api.onFilterChanged();
  });
  await waitFor(() => expect(api.getDisplayedRowCount()).toBe(0));
  expect(projection().rows).toHaveLength(6);
  expect(api.getFilterModel()).toHaveProperty("date");
});

it("shows the filtered date bounds in chronological order and the focused field's currency", async () => {
  const monetary = {
    ...fields.PCE,
    unit: "millions",
    currency: "USD",
    requested_transform: null,
  };
  const supplied = parseFinancialEvidence("fred", {
    results: rows,
    extra: {
      results_metadata: {
        __qopenbb_financial__: { ...meta, fields: { ...fields, PCE: monetary } },
      },
    },
  });
  render(<Harness supplied={supplied} />);
  await screen.findByRole("status");
  const api = runtime.gridRef.current!.api;
  await act(async () => {
    api.applyColumnState({ state: [{ colId: "date", sort: "desc" }] });
    await api.setColumnFilterModel("date", {
      filterType: "text",
      type: "startsWith",
      filter: "2024-02",
    });
    api.onFilterChanged();
    api.setFocusedCell(0, "PCE");
  });
  await waitFor(() =>
    expect(screen.getByText(/^PCE · FRED/)).toHaveTextContent("USD · millions"),
  );
  expect(api.getDisplayedRowAtIndex(0)?.data.date).toBe("2024-02-29");
  expect(screen.getByText(/4 included · 2 excluded/)).toHaveTextContent(
    "2024-02-28 – 2024-02-29",
  );
  act(() => api.setFocusedCell(0, "DFII10"));
  await waitFor(() =>
    expect(screen.getByText(/^DFII10 · FRED/)).not.toHaveTextContent("USD"),
  );
});
