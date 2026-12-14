import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type GridApi, AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { captureTableReturn } from "~/components/General/Table/TableExploration";
import { ExploreEntry } from "~/components/General/Table/Chart/ExploreEntry";
import { JourneyEntryContext } from "~/components/General/Table/Chart/JourneyEntryContext";
import { captureTable } from "~/lib/exploration/journey/capture";
import { project } from "~/components/Widgets/Monitor/display";
import { useHistory } from "~/components/Widgets/Monitor/History";
import { example, req, revision } from "../monitor/example";
import type { SourceRow, ObservationRef } from "~/lib/exploration/selection";
import { createSelection } from "~/lib/exploration/selection";

vi.mock("~/components/Widget.context", () => ({
  useWidgetContext: () => ({ uuid: "grid" }),
}));
vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({ tabId: "dashboard", currentTab: "Income" }),
}));
vi.mock("~/lib/exploration/usePersonalReplay", () => ({
  usePersonalReplay: () => ({}),
}));
vi.mock("~/components/General/Table/Chart/Explore", () => ({ Explore: () => null }));
const user = { token: "test" };
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign((select: Function) => select({ user }), {
    getState: () => ({ user }),
  }),
}));

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;
const resolve = vi.hoisted(() => vi.fn());
vi.mock("~/lib/monitor/transport", () => ({ monitorTransport: () => ({ resolve }) }));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: () => null,
}));
it("passes only authorized active observations and the opening return target to the host", async () => {
  const ref = {
    source: "fred",
    dataset: "economy.fred_series",
    instrument: "DFII10",
    field: "DFII10",
    rowId: "key",
    basis: "level",
    unit: "percent",
    currency: null,
    scale: "1",
    revision: "edition",
    period: "2025-03-01",
    institution: "Board",
  };
  const rows = [ref, { ...ref, field: "PCE", instrument: "PCE", rowId: "pce" }].map(
    (ref) => ({ ref, amount: "3", sourceLink: "#source" }),
  );
  const view = createSelection({
    revision: "local-view",
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [],
  });
  if (view.status !== "ready") throw Error(view.reason);
  const source = {
    widget: "economy_fred_series_fred_obb",
    symbol: "DFII10,PCE",
    cutoff: ref.period,
    start: null,
    end: ref.period,
  } as const;
  const capture = captureTable(view, source, "DFII10");
  const authorize = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const frame = {
    selection: view,
    research: { signal: new AbortController().signal, authorize },
    title: "FRED",
    cutoff: source.cutoff,
  };
  const launch = vi.fn();
  ModuleRegistry.registerModules([AllCommunityModule]);
  let api: GridApi;
  render(
    <JourneyEntryContext.Provider value={launch}>
      <button type="button">Return to source</button>
      <AgGridReact
        domLayout="autoHeight"
        rowData={[{ series: "DFII10" }, { series: "PCE" }]}
        columnDefs={[{ field: "series" }]}
        onGridReady={(event) => {
          api = event.api;
        }}
      />
      <ExploreEntry
        frame={frame}
        source={source}
        capture={capture}
        captureReturn={(mode) => captureTableReturn(api, null, mode)}
      />
    </JourneyEntryContext.Provider>,
  );
  await waitFor(() => expect(api?.getDisplayedRowCount()).toBe(2));
  act(() => api.setFocusedCell(0, "series"));
  const button = screen.getByRole("button", { name: "Explore" });
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(launch).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(launch).toHaveBeenCalledOnce());
  expect(authorize.mock.calls[0][1]).toEqual([rows[0]]);
  expect(launch.mock.calls[0][0]).toMatchObject({
    selection: capture!.selection,
    frame: { selection: { rows: [rows[0]] } },
    focus: { kind: "row", key: ref.rowId },
    origin: { widget: "grid", tab: "Income", dashboard: "dashboard" },
  });
  expect(launch.mock.calls[0][0].trigger === button).toBe(true);
  act(() => api.setFocusedCell(1, "series"));
  const later = screen.getByRole("gridcell", { name: "PCE" });
  expect(later).toHaveFocus();
  screen.getByRole("button", { name: "Return to source" }).focus();
  launch.mock.calls[0][0].restore();
  expect(document.activeElement === later).toBe(true);
});

it("opens the inspected AAPL index mark with MSFT as the return benchmark", async () => {
  const selected = "fmp:NASDAQ:MSFT:USD:common";
  const comparison = "fmp:NASDAQ:AAPL:USD:common";
  const data = example("indexed", ["2", "3"], "150", "100 × 3 / 2");
  const query = {
    ...req,
    selected,
    comparison,
    members: [selected, comparison],
    active: [selected, comparison],
  };
  const f = data.findings[0];
  if (f.status !== "checked") throw Error();
  Object.assign(f.mark, {
    scope: "comparison",
    measure: "indexed",
    instrument: selected,
  });
  const peer = structuredClone(f);
  peer.mark.instrument = comparison;
  peer.operands.forEach((o) => {
    o.observation_key += "b";
  });
  data.findings.push(peer);
  for (const cap of data.capabilities) cap.instrument = selected;
  data.capabilities.push(
    ...data.capabilities.map((c) => ({ ...c, instrument: comparison })),
  );
  for (const o of data.observations) {
    Object.assign(o.candidate, {
      key: selected,
      ticker: "MSFT",
      identifier: "MSFT",
      exchange: "NASDAQ",
      provider: "fmp",
    });
    o.provider = "fmp";
  }
  data.observations.push(
    ...data.observations.map((o) => ({
      ...o,
      key: o.key + "b",
      candidate: {
        ...o.candidate,
        key: comparison,
        identifier: "AAPL",
        ticker: "AAPL",
      },
    })),
  );
  const projection = project(data, "native", query);
  resolve.mockResolvedValue({ candidates: [...new Map(data.observations.map(o => [o.candidate.key, o.candidate])).values()] });
  function Chart() {
    const history = useHistory(
      projection,
      query,
      revision,
      undefined,
      undefined,
      undefined,
      true,
    );
    return (
      <>
        {history.source}
        {history.history}
      </>
    );
  }
  const launch = vi.fn();
  render(
    <JourneyEntryContext.Provider value={launch}>
      <Chart />
    </JourneyEntryContext.Provider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: /^fmp:NASDAQ:AAPL:.*indexed/ }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Explore" }));
  await waitFor(() => expect(launch).toHaveBeenCalledOnce());
  const entry = launch.mock.calls[0][0];
  expect(entry.frame.title).toBe("Explore AAPL");
  expect(entry.frame.benchmark).toBe(selected);
  expect(entry.source).toMatchObject({ instrument: comparison, comparison: selected });
  expect(entry.selection).toMatchObject({
    subject: { symbol: "AAPL" },
    inputs: { benchmark: { symbol: "MSFT" } },
  });
  expect(entry.frame.selection.rows.map((r: SourceRow) => r.ref)).toEqual(
    entry.selection.rows,
  );
  expect(entry.selection.rows.map((r: ObservationRef) => r.instrument)).toEqual([
    comparison,
    comparison,
  ]);
  expect(entry.frame.selection.inspector.derivation.method.id).toBe("indexed");
  expect(resolve).toHaveBeenCalledWith(
    expect.objectContaining({ text: "AAPL" }),
    expect.anything(),
  );
});
