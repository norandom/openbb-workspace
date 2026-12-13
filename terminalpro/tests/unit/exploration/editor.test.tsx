import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AllCommunityModule, getGridApi, ModuleRegistry } from "ag-grid-community";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient } from "~/api/api";
import { Explore } from "~/components/General/Table/Chart/Explore";
import { historicalAnnual } from "~/components/Widgets/EquityAnalysis/annualEvidence";
import type { ResearchAccess } from "~/lib/exploration/research";
import { createSelection } from "~/lib/exploration/selection";
import { useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import { archive, day, line } from "../fixtures/specialistCallers";
import { explorationFixtures } from "./fixtures";

vi.unmock("ag-grid-community");
vi.unmock("~/components/General/Table/hooks");
let plotProps: any;
const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: forwardRef((props: any, ref) => {
    useImperativeHandle(ref, () => ({ navigate }));
    plotProps = props;
    const { options, onResize } = props;
    useEffect(() => onResize?.({ width: 800, height: 500 }), []);
    return <output data-testid="plot-options">{JSON.stringify(options.series)}</output>;
  }),
}));

// jsdom does not implement the native dialog top layer.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
ModuleRegistry.registerModules([AllCommunityModule]);
afterEach(() => {
  cleanup();
  useAuthStore.setState({ user: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const { dated, handoff } = explorationFixtures;
function Parent({ research }: { research?: ResearchAccess } = {}) {
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  const selection = createSelection({
    rows: dated.rows,
    rowIds: handoff.opening.selectedRowIds,
    revision: handoff.opening.viewRevision,
    bindings: [handoff.inspect],
  });
  if (selection.status !== "ready") throw new Error(selection.reason);
  return (
    <main>
      <button type="button" onClick={(event) => setOpener(event.currentTarget)}>
        Explore
      </button>
      {opener && (
        <Explore
          research={research}
          title="Real yield"
          cutoff="2024-03-04 UTC"
          selection={selection}
          returnFocus={opener}
          onClose={() => setOpener(null)}
        />
      )}
    </main>
  );
}

it("edits a disposable native chart and grid, isolates shortcuts and restores focus", async () => {
  const fetcher = vi.fn();
  const shortcut = vi.fn();
  const write = vi.spyOn(useAppStore.getState(), "updateWidget");
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click");
  vi.stubGlobal("fetch", fetcher);
  document.addEventListener("keydown", shortcut);
  try {
    render(<Parent />);
    const opener = screen.getByRole("button", { name: "Explore" });
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Real yield" });
    const close = within(dialog).getByRole("button", { name: "Return" });
    await within(dialog).findByRole("button", { name: "Line. Selected" });
    const plot = within(dialog).getByTestId("plot-options");
    await waitFor(() => expect(plot.textContent).toContain("1.84"));
    expect(plot.textContent).toContain("1.85");
    expect(plot.textContent).not.toContain("1.82");
    const table = within(dialog).getByRole("grid");
    expect(table.querySelectorAll('[row-id="yield:0229"]').length).toBeGreaterThan(0);
    expect(within(table).getByText("1.840")).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /export|download/i }),
    ).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Grouped Bar" }));
    await within(dialog).findByRole("button", { name: "Grouped Bar. Selected" });
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "Set Up" }));
    const category = await within(dialog).findByRole("combobox", { name: "Category" });
    fireEvent.change(category, { target: { value: "instrument" } });
    await waitFor(() => expect(category).toHaveValue("instrument"));
    expect(fireEvent.keyDown(close, { key: "s", ctrlKey: true, shiftKey: true })).toBe(
      false,
    );
    expect(fireEvent.keyDown(document, { key: "s", metaKey: true })).toBe(false);
    expect(shortcut).not.toHaveBeenCalled();
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
    fireEvent.click(opener);
    expect(
      await screen.findByRole("button", { name: "Line. Selected" }),
    ).toBeInTheDocument();
    for (const effect of [write, fetcher, apiClient.get, apiClient.post, download])
      expect(effect).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", shortcut);
  }
}, 15000);

it("links current chart marks and grid rows across filtering, grouping and reset", async () => {
  render(<Parent />);
  fireEvent.click(screen.getByRole("button", { name: "Explore" }));
  await screen.findByText("2 included · 2 excluded");
  await waitFor(() =>
    expect(plotProps.options.series?.[0]?.data?.[1]?.id).toBeTruthy(),
  );
  const firstPaint = plotProps;
  const [first, second] = firstPaint.options.series[0].data;
  expect(firstPaint.options.series[0].showSymbol).toBe(true);
  act(() => firstPaint.onDatumSelect(second.id));
  const inspector = screen.getByRole("region", { name: "Observation inspector" });
  expect(within(inspector).getByText("1.850")).toBeInTheDocument();
  expect(within(inspector).getByRole("link")).toHaveAttribute(
    "href",
    dated.rows[2].sourceLink,
  );
  expect(within(inspector).getByRole("link")).toHaveAttribute("target", "_blank");
  const grid = screen.getByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  expect(api.getSelectedRows().map((r) => r.rowId)).toEqual(["yield:0229-alt"]);
  act(() =>
    api.setFilterModel({
      rowId: { filterType: "text", type: "equals", filter: "yield:0229" },
    }),
  );
  await screen.findByText("1 included · 3 excluded");
  await screen.findByText(/inspected observation was excluded/i);
  await waitFor(() => expect(plotProps.options.series?.[0]?.data).toHaveLength(1));
  act(() => firstPaint.onDatumSelect(first.id));
  expect(within(inspector).queryByText("1.840")).toBeNull();
  fireEvent.click(grid.querySelector('[row-id="yield:0229"] [role="gridcell"]')!);
  expect(await within(inspector).findByText("1.840")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset analysis" }));
  expect(screen.getByRole("button", { name: "Reset analysis" })).toHaveFocus();
  await screen.findByText("2 included · 2 excluded");
  await waitFor(() => expect(plotProps.options.series?.[0]?.data).toHaveLength(2));
  const restoredGrid = screen.getByRole("grid");
  const restoredApi = getGridApi(
    restoredGrid.closest("[grid-id]")!.getAttribute("grid-id")!,
  )!;
  act(() =>
    restoredApi.applyColumnState({ state: [{ colId: "rowId", sort: "desc" }] }),
  );
  await waitFor(() =>
    expect(plotProps.options.series?.[0]?.data?.[0]?.value).toContain(1.85),
  );
  act(() => plotProps.onDatumSelect(plotProps.options.series[0].data[0].id));
  const sortedInspector = screen.getByRole("region", { name: "Observation inspector" });
  expect(within(sortedInspector).getByText("yield:0229-alt")).toBeInTheDocument();
  act(() => restoredApi.applyColumnState({ state: [{ colId: "rowId", sort: null }] }));
  await waitFor(() =>
    expect(plotProps.options.series?.[0]?.data?.[0]?.value).toContain(1.84),
  );
}, 15000);

it("clears an unavailable plotted selection while retaining the visible observations", async () => {
  render(<Parent />);
  fireEvent.click(screen.getByRole("button", { name: "Explore" }));
  await waitFor(() =>
    expect(plotProps.options.series?.[0]?.data?.[1]?.id).toBeTruthy(),
  );
  act(() => plotProps.onDatumSelect(plotProps.options.series[0].data[1].id));
  const inspector = screen.getByRole("region", { name: "Observation inspector" });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Set Up" }));
  expect(within(inspector).getByText("yield:0229-alt")).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("switch", { name: "Aggregate" }));
  await screen.findByText(/aggregation requires a verified method/i);
  expect(plotProps.options.series ?? []).toHaveLength(0);
  expect(screen.getByText("2 included · 2 excluded")).toBeInTheDocument();
  expect(within(inspector).queryByText("yield:0229-alt")).toBeNull();
  expect(screen.queryByText(/inspected observation was excluded/i)).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Aggregation method" }), {
    target: { value: "last" },
  });
  await waitFor(() => expect(plotProps.options.series?.[0]?.data).toHaveLength(1));
  act(() => plotProps.onDatumSelect(plotProps.options.series[0].data[0].id));
  const grouped = screen.getByRole("region", { name: "Observation inspector" });
  expect(
    within(grouped)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual(dated.rows.slice(1, 3).map((r) => r.sourceLink));
}, 15000);

it("exposes plotted series provenance and keeps the selected rows during navigation", async () => {
  render(<Parent />);
  fireEvent.click(screen.getByRole("button", { name: "Explore" }));
  const sources = await screen.findByRole("region", { name: "Series sources" });
  for (const value of [
    "fred",
    "DFII10",
    "value",
    "percent",
    "Scale 1",
    "real-yield",
    "2024-02-29",
  ])
    expect(sources).toHaveTextContent(value);
  await waitFor(() =>
    expect(plotProps.options.dataZoom?.[0]?.id).toBe("openbb-navigator"),
  );
  act(() => plotProps.onDatumSelect(plotProps.options.series[0].data[1].id));
  const controls = screen.getByRole("group", { name: "Chart controls" });
  for (const name of ["Zoom in", "Pan right", "Pan left", "Zoom out", "Reset zoom"])
    fireEvent.click(within(controls).getByRole("button", { name }));
  expect(navigate.mock.calls.map(([command]) => command)).toEqual([
    "in",
    "right",
    "left",
    "out",
    "reset",
  ]);
  expect(screen.getByText("2 included · 2 excluded")).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Observation inspector" }),
  ).toHaveTextContent("yield:0229-alt");
  fireEvent.click(within(controls).getByRole("button", { name: "Focus chart" }));
  expect(screen.getByRole("region", { name: "Chart viewport" })).toHaveFocus();
  expect(screen.queryByRole("grid")).toBeNull();
  fireEvent.click(within(controls).getByRole("button", { name: "Source table" }));
  expect(screen.getByRole("grid")).toContainElement(
    document.activeElement as HTMLElement,
  );
}, 15000);

it("binds the keyboard to the pointer datum and keyboard-selectable grid row after sorting and family changes", async () => {
  render(<Parent />);
  fireEvent.click(screen.getByRole("button", { name: "Explore" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.data?.length).toBe(2));
  const grid = screen.getByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  act(() => api.applyColumnState({ state: [{ colId: "rowId", sort: "desc" }] }));
  for (const family of ["Line", "Grouped Bar", "Grouped Column"]) {
    if (family !== "Line")
      fireEvent.click(screen.getByRole("button", { name: family }));
    await screen.findByRole("button", { name: `${family}. Selected` });
    await waitFor(() => {
      const cursor = plotProps.keyboardNavigation?.series[0]?.points?.[0];
      expect(cursor?.id).toBeTruthy();
      expect(cursor?.id).toBe(plotProps.options.series[0].data[0].id);
    });
    act(() => plotProps.onDatumSelect(plotProps.options.series[0].data[0].id));
    const inspector = screen.getByRole("region", { name: "Observation inspector" });
    expect(inspector).toHaveTextContent("yield:0229-alt");
    for (const [rowId, key] of [
      ["yield:0229", "Enter"],
      ["yield:0229-alt", " "],
    ]) {
      const cell = grid.querySelector<HTMLElement>(
        `[row-id="${rowId}"] [role="gridcell"]`,
      )!;
      cell.focus();
      fireEvent.keyDown(cell, { key });
      await waitFor(() =>
        expect(api.getSelectedRows().map((r) => r.rowId)).toEqual([rowId]),
      );
      expect(inspector).toHaveTextContent(rowId);
    }
  }
}, 15000);

async function openComparison(comparable = false, amounts: readonly string[] = []) {
  const { paired } = explorationFixtures;
  const rows = [...paired.left, ...paired.right].map((row, i) => ({
    ...row,
    amount: amounts[i] ?? row.amount,
    ref: {
      ...(comparable && row.ref.instrument === "GLD" ? paired.left[0].ref : row.ref),
      instrument: row.ref.instrument,
      rowId: row.ref.rowId,
      period: row.ref.period,
      frequency: paired.frequency,
    },
  }));
  const selection = createSelection({
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [],
    revision: "compare",
  });
  if (selection.status !== "ready") throw Error(selection.reason);
  render(
    <Explore
      selection={selection}
      title="Comparison"
      cutoff="2024-03-04 UTC"
      onClose={() => {}}
    />,
  );
  fireEvent.mouseDown(
    await screen.findByRole("tab", { name: "Set Up" }, { timeout: 8000 }),
  );
  await screen.findByRole("region", { name: "Series alignment" });
  return rows;
}

it("adds and removes a comparison and inspects matched dates from the shared gallery", async () => {
  const rows = await openComparison();
  const alignment = await screen.findByRole("region", { name: "Series alignment" });
  expect(alignment).toHaveTextContent("2 matched");
  expect(alignment).toHaveTextContent("DFII10 only 1");
  expect(alignment).toHaveTextContent("GLD only 1");
  expect(plotProps.options.yAxis.map((a: any) => a.name)).toEqual([
    expect.stringContaining("percent"),
    expect.stringContaining("USD"),
  ]);
  expect(plotProps.options.series.map((s: any) => s.yAxisIndex)).toEqual([0, 1]);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Chart" }));
  fireEvent.click(await screen.findByRole("button", { name: "Scatter" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.type).toBe("scatter"));
  const [first, second] = plotProps.options.series[0].data;
  expect([first.value, second.value]).toEqual([
    [1.82, 188.25],
    [1.81, 191],
  ]);
  expect(plotProps.options.xAxis[0].min).toBe(1.8093);
  expect(plotProps.options.xAxis[0].max).toBeGreaterThan(1.82);
  expect(plotProps.options.yAxis[0].max).toBeGreaterThan(191);
  expect(plotProps.options.yAxis[0].nameGap).toBeGreaterThan(40);
  expect(plotProps.keyboardNavigation.series[0].points[1].id).toBe(second.id);
  act(() => plotProps.onDatumSelect(second.id));
  const inspector = screen.getByRole("region", { name: "Observation inspector" });
  expect(
    within(inspector)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual([rows[2].sourceLink, rows[5].sourceLink]);
  fireEvent.click(screen.getByRole("button", { name: "Heatmap" }));
  await screen.findByText(/heatmap requires/i);
  expect(plotProps.options.series ?? []).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Line" }));
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Set Up" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Remove GLD/ }));
  await waitFor(() => expect(plotProps.options.series?.length).toBe(1));
  expect(screen.queryByRole("region", { name: "Series alignment" })).toBeNull();
}, 15000);

it("plots compatible instrument-by-date cells with unselectable blanks", async () => {
  await openComparison(true);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Chart" }));
  fireEvent.click(await screen.findByRole("button", { name: "Heatmap" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.type).toBe("custom"));
  const cells = plotProps.options.series[0].data;
  expect(cells).toHaveLength(8);
  const geometry = { x: 0, y: 0, width: 400, height: 300 };
  const text = plotProps.options.series[0]
    .renderItem(
      { dataIndex: 0, coordSys: geometry },
      { coord: () => [150, 75], size: () => [100, 60] },
    )
    .children.at(-1).style.text;
  expect(text).toBe("1.820");
  expect(plotProps.options.tooltip.formatter({ dataIndex: 1 })).toContain("188.250");
  expect(cells.filter((c: any) => c.value.length === 2)).toHaveLength(2);
  expect(plotProps.keyboardNavigation.series[0].points.filter(Boolean)).toHaveLength(6);
  act(() => plotProps.onDatumSelect(cells.at(-1).id));
  expect(
    screen.getByRole("region", { name: "Observation inspector" }),
  ).toHaveTextContent("gold:0304");
}, 15000);

it("retains each source amount in labels, tooltips and keyboard descriptions when plotted numbers coincide", async () => {
  const amounts = [
    "1.00000000000000001",
    "0.900",
    "1.20",
    "1.00000000000000002",
    "1.30",
    "1.200",
  ];
  await openComparison(true, amounts);
  await screen.findByRole("region", { name: "Series alignment" });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Chart" }));
  fireEvent.click(await screen.findByRole("button", { name: "Heatmap" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.type).toBe("custom"));
  const geometry = { x: 0, y: 0, width: 900, height: 300 };
  for (const [index, amount] of [
    [0, amounts[0]],
    [1, amounts[3]],
    [6, amounts[2]],
    [7, amounts[5]],
  ] as const) {
    const cell = plotProps.options.series[0].renderItem(
      { dataIndex: index, coordSys: geometry },
      { coord: () => [350, 75], size: () => [400, 60] },
    );
    expect(cell.children.at(-1).style.text).toBe(amount);
    expect(
      plotProps.options.tooltip.formatter({ dataIndex: index }).endsWith(`: ${amount}`),
    ).toBe(true);
    expect(
      plotProps.keyboardNavigation.series[0].points[index].label.endsWith(` ${amount}`),
    ).toBe(true);
  }
  fireEvent.click(screen.getByRole("button", { name: "Scatter" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.type).toBe("scatter"));
  for (const [i, left, right] of [
    [0, amounts[0], amounts[3]],
    [1, amounts[2], amounts[5]],
  ] as const) {
    const point = plotProps.options.series[0].data[i];
    const tooltip = plotProps.options.tooltip.formatter({ data: point });
    expect(tooltip).toContain(`percent: ${left}<br/>`);
    expect(tooltip.endsWith(`percent: ${right}`)).toBe(true);
    expect(plotProps.keyboardNavigation.series[0].points[i].label).toBe(
      [point.metadata.category, `DFII10 percent ${left}`, `GLD percent ${right}`].join(
        ", ",
      ),
    );
  }
  fireEvent.click(screen.getByRole("button", { name: "Line" }));
  await waitFor(() => expect(plotProps.options.series?.[0]?.type).toBe("line"));
  for (const [i, amount] of [
    [0, amounts[2]],
    [1, amounts[5]],
  ] as const) {
    const series = plotProps.options.series[i];
    expect(series.label.formatter({ dataIndex: 3 })).toBe(amount);
    expect(
      plotProps.options.tooltip.formatter({ dataIndex: 3, seriesId: series.id }),
    ).toMatch(new RegExp(`${amount.replace(".", "\\.")}(?:<|$)`));
    expect(
      plotProps.keyboardNavigation.series[i].points[3].label.endsWith(`, ${amount}`),
    ).toBe(true);
  }
}, 15000);

function openResearch(authorize: ResearchAccess["authorize"]) {
  const grant = new AbortController();
  useAuthStore.setState({
    user: {
      uuid: "test-analyst",
      token: "test-session",
      email: "",
      username: "",
      entity_name: null,
      role: null,
    },
  });
  render(<Parent research={{ signal: grant.signal, authorize }} />);
  const origin = screen.getByRole("button", { name: "Explore" });
  fireEvent.click(origin);
  return { grant, origin };
}

async function previewWidget(name: string, root: HTMLElement = document.body) {
  fireEvent.click(
    await within(root).findByRole("button", { name: "Research widgets" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: `Preview ${name}` }));
  return screen.getByRole("dialog", { name: "Research widgets" });
}

it("returns through two native research widgets to the filtered mounted editor", async () => {
  const authorize = vi.fn().mockResolvedValue(true);
  const write = vi.spyOn(useAppStore.getState(), "updateWidget");
  const { origin } = openResearch(authorize);
  const grid = await screen.findByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  act(() =>
    api.setFilterModel({
      rowId: { filterType: "text", type: "equals", filter: "yield:0229" },
    }),
  );
  await screen.findByText("1 included · 3 excluded");
  fireEvent.click(grid.querySelector('[row-id="yield:0229"] [role="gridcell"]')!);
  await within(
    screen.getByRole("region", { name: "Observation inspector" }),
  ).findByText("yield:0229");
  const opener = screen.getByRole("button", { name: "Research widgets" });
  const preview = await previewWidget("Research chart");
  expect(preview).toHaveTextContent("DFII10");
  expect(preview).toHaveTextContent("real-yield");
  expect(preview).toHaveTextContent("synthetic-fred-1");
  expect(preview).toHaveTextContent("2024-03-04 UTC");
  fireEvent.click(within(preview).getByRole("button", { name: "Open widget" }));
  const chart = await screen.findByRole("dialog", { name: "Research chart" });
  const chartType = within(chart).getByRole("combobox", {
    name: "Research chart type",
  });
  fireEvent.change(chartType, { target: { value: "bar" } });
  const chartOpener = within(chart).getByRole("button", { name: "Research widgets" });
  const next = await previewWidget("Dated evidence", chart);
  fireEvent.click(within(next).getByRole("button", { name: "Open widget" }));
  const evidence = await screen.findByRole("dialog", { name: "Dated evidence" });
  expect(within(evidence).getByRole("table")).toHaveTextContent("1.840");
  expect(evidence).not.toHaveTextContent("1.850");
  fireEvent.click(within(evidence).getByRole("button", { name: "Back" }));
  expect(chartType).toHaveValue("bar");
  expect(chartOpener).toHaveFocus();
  fireEvent.click(within(chart).getByRole("button", { name: "Back" }));
  expect(opener).toHaveFocus();
  expect(screen.getByRole("grid")).toBe(grid);
  expect(api.getDisplayedRowCount()).toBe(1);
  expect(
    screen.getByRole("region", { name: "Observation inspector" }),
  ).toHaveTextContent("yield:0229");
  expect(
    authorize.mock.calls.map(([id, rows]) => [id, rows.map((r) => r.ref.rowId)]),
  ).toEqual([
    ["research-chart", ["yield:0229"]],
    ["dated-evidence", ["yield:0229"]],
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Return" }));
  expect(origin).toHaveFocus();
  expect(write).not.toHaveBeenCalled();
}, 15000);

it.each([
  "revocation",
  "logout",
])("clears every frame and rejects a late allowed reply after %s", async (event) => {
  let allow!: (value: boolean) => void;
  let pending!: AbortSignal;
  const { grant } = openResearch((_id, _rows, signal) => {
    pending = signal;
    return new Promise<boolean>((resolve) => {
      allow = resolve;
    });
  });
  const preview = await previewWidget("Dated evidence");
  fireEvent.click(within(preview).getByRole("button", { name: "Open widget" }));
  expect(pending.aborted).toBe(false);
  act(() => {
    if (event === "revocation") grant.abort();
    else useAuthStore.setState({ user: null });
  });
  expect(pending.aborted).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => allow(true));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body).not.toHaveTextContent("1.840");
});

it("explains incompatible dates and recovers when widget authorization fails", async () => {
  const authorize = vi
    .fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(false);
  openResearch(authorize);
  const preview = await previewWidget("Dated evidence");
  expect(
    within(preview).getByRole("button", { name: "Preview Research chart" }),
  ).toBeDisabled();
  expect(preview).toHaveTextContent(/multiple observations/i);
  fireEvent.click(within(preview).getByRole("button", { name: "Open widget" }));
  await within(preview).findByRole("alert");
  fireEvent.click(within(preview).getByRole("button", { name: "Open widget" }));
  await within(preview).findByText(/permission denied/i);
  expect(screen.queryByRole("dialog", { name: "Dated evidence" })).toBeNull();
});

it("saves live chart and grid choices, keeps failed edits, and reopens after a new login and edition review", async () => {
  const { MemoryRouter } = await import("react-router-dom");
  const { TabContext } = await import("~/lib/contexts/TabContext");
  const { WidgetContext } = await import("~/components/Widget.context");
  const { ExploreEntry, useReopenSource } = await import(
    "~/components/General/Table/Chart/ExploreEntry"
  );
  const { seriesKey } = await import("~/lib/exploration/alignment");
  const rootId = crypto.randomUUID();
  const dashboard = crypto.randomUUID();
  const widget = crypto.randomUUID();
  const root = {
    index: rootId,
    isFolder: true,
    isRoot: true,
    children: [dashboard],
    data: { name: "root" },
  };
  const { items, itemsStoredInCloud } = useAppStore.getState();
  useAppStore.setState({
    items: { [rootId]: root },
    itemsStoredInCloud: { [rootId]: root },
  });
  const remote: Record<string, any> = {
    [rootId]: { creator: true, is_shared: false, content: root },
  };
  const post = vi.mocked(apiClient.post);
  vi.mocked(apiClient.get).mockImplementation(async () => ({
    data: { owned: remote },
  }));
  post
    .mockRejectedValueOnce(new Error("Save unavailable"))
    .mockImplementation(async (_url, body: any) => {
      for (const [id, content] of Object.entries(body.items))
        remote[id] = { creator: true, is_shared: false, content };
      return { data: { success: true } };
    });
  const granted = vi.fn().mockResolvedValue(true);
  function SourceQuery() {
    const source = useReopenSource();
    return (
      <output aria-label="FRED query source">{source ? "saved" : "dashboard"}</output>
    );
  }
  function openSource(edition: string, saved?: string) {
    useAuthStore.setState({
      user: { uuid: "analyst", token: crypto.randomUUID() } as any,
    });
    const rows = dated.rows.map((row) => ({
      ...row,
      ref: { ...row.ref, revision: edition },
    }));
    const selection = createSelection({
      rows,
      revision: edition,
      rowIds: handoff.opening.selectedRowIds,
      bindings: [],
    });
    if (selection.status !== "ready") throw new Error(selection.reason);
    const frame = {
      selection,
      title: "Source analysis",
      cutoff: "2024-03-04",
      research: { signal: new AbortController().signal, authorize: granted },
    };
    const source = {
      widget: "economy_fred_series_fred_obb" as const,
      symbol: "DFII10",
      start: "2024-02-01",
      end: "2024-03-04",
      cutoff: "2024-03-04",
    };
    return render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: `/app/${dashboard}`,
            state: saved ? { personal: saved, widget } : undefined,
          },
        ]}
      >
        <TabContext.Provider
          value={{
            tabId: dashboard,
            currentTab: "Search",
            getWidget: () => null,
            layouts: [],
          }}
        >
          <WidgetContext.Provider value={{ uuid: widget } as any}>
            <SourceQuery />
            <section aria-label="Source history">
              <table>
                <tbody>
                  {selection.rows.map(({ ref }) => (
                    <tr key={ref.rowId}>
                      <td>
                        <button type="button" aria-label={ref.rowId}>
                          {ref.period}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <ExploreEntry
              frame={frame}
              source={source}
              savedTarget
              captureReturn={() => {
                const history = screen.getByRole("region", { name: "Source history" });
                const row = within(history).getByRole("button", {
                  name: selection.rows[0].ref.rowId,
                });
                const scroll = history.scrollTop;
                return () => {
                  history.scrollTop = scroll;
                  row.focus({ preventScroll: true });
                };
              }}
            />
          </WidgetContext.Provider>
        </TabContext.Provider>
      </MemoryRouter>,
    );
  }
  try {
    const first = openSource("edition-a");
    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    await screen.findByRole("button", { name: "Line. Selected" }, { timeout: 5000 });
    await waitFor(() => expect(plotProps?.options?.series?.[0]?.data?.length).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: "Grouped Bar" }));
    await screen.findByRole("button", { name: "Grouped Bar. Selected" });
    const api = getGridApi(
      screen.getByRole("grid").closest("[grid-id]")!.getAttribute("grid-id")!,
    )!;
    const numeric = seriesKey({ ...dated.rows[0].ref, revision: "edition-a" });
    act(() =>
      api.setFilterModel({
        [numeric]: { filterType: "number", type: "greaterThan", filter: 1.84 },
      }),
    );
    await screen.findByText("1 included · 3 excluded");
    const save = screen.getByRole("button", { name: "Save as personal copy" });
    fireEvent.click(save);
    await screen.findByRole("alert");
    expect(api.getDisplayedRowCount()).toBe(1);
    fireEvent.click(save);
    const link = await screen.findByRole("link", { name: "Open personal copy" });
    const id = link.getAttribute("href")!.split("/").at(-1)!;
    const posted = post.mock.calls.at(-1)![1] as { items: Record<string, unknown> };
    expect(Object.keys(posted.items)).toEqual([id]);
    const recipe = remote[id].content.data.widgets[0].storage.investigation;
    expect(recipe.chart.family).toBe("groupedBar");
    expect(recipe.chart.filters).toHaveLength(1);
    expect(JSON.stringify(remote[id])).not.toMatch(
      /source\.example|edition-a|yield:0229/,
    );
    first.unmount();
    const cancelled = openSource("edition-b", id);
    await screen.findByRole("region", { name: "Changed investigation coverage" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.getByLabelText("FRED query source")).toHaveTextContent("dashboard"),
    );
    cancelled.unmount();
    openSource("edition-b", id);
    await screen.findByRole("region", { name: "Changed investigation coverage" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use current coverage" }));
    await screen.findByRole("button", { name: "Grouped Bar. Selected" });
    await screen.findByText("1 included · 3 excluded");
    expect(post).toHaveBeenCalledTimes(2);
    const history = screen.getByRole("region", { name: "Source history" });
    history.scrollTop = 96;
    fireEvent.click(screen.getByRole("button", { name: "Return" }));
    expect(
      within(history).getByRole("button", { name: handoff.opening.selectedRowIds[0] }),
    ).toHaveFocus();
    expect(history.scrollTop).toBe(0);
    await waitFor(() =>
      expect(screen.getByLabelText("FRED query source")).toHaveTextContent("dashboard"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    await screen.findByRole("button", { name: "Line. Selected" }, { timeout: 5000 });
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    useAppStore.setState({ items, itemsStoredInCloud });
  }
}, 20000);

it("opens the annual report and provider on the same fiscal dates and removes unrelated source rows from a single-series plot", async () => {
  const prior = { ...line.points[0], year: 2023, provider: -5, report: -4 };
  const evidence = historicalAnnual(
    { ...archive, periodEnds: ["2023-06-30", day] },
    { ...line, points: [prior, ...line.points] },
    "/archive",
  )!;
  const selection = createSelection({
    rows: evidence.rows,
    rowIds: evidence.rows.map((r) => r.ref.rowId),
    bindings: [],
    revision: "annual",
  });
  if (selection.status !== "ready") throw Error(selection.reason);
  render(
    <Explore
      selection={selection}
      title="Annual"
      cutoff={archive.frozen}
      onClose={() => {}}
    />,
  );
  await screen.findByRole("button", { name: "Grouped Column. Selected" });
  await waitFor(() => {
    const series = plotProps.options.series;
    expect(series?.map((s: any) => s.data.map((d: any) => d.value))).toEqual([
      [-5, -2],
      [-4, -3],
    ]);
  });
  act(() => plotProps.onDatumSelect(plotProps.options.series[1].data[1].id));
  expect(
    screen.getByRole("region", { name: "Observation inspector" }),
  ).toHaveTextContent(evidence.rows[3].ref.rowId);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Set Up" }));
  fireEvent.click(await screen.findByRole("button", { name: /Remove .*net_income/ }));
  await waitFor(() =>
    expect(
      plotProps.options.series?.map((s: any) => s.data.map((d: any) => d.value)),
    ).toEqual([[-5, -2]]),
  );
  expect(
    getGridApi(
      screen.getByRole("grid").closest("[grid-id]")!.getAttribute("grid-id")!,
    )!.getDisplayedRowCount(),
  ).toBe(4);
}, 15000);
