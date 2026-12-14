import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { forwardRef, useEffect, useImperativeHandle } from "react";
import { readFileSync } from "node:fs";
import {
  act,
  within,
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { AllCommunityModule, getGridApi, ModuleRegistry } from "ag-grid-community";
import { afterEach, expect, it, vi } from "vitest";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { OverlayContainerContext } from "~/components/ds/dialogs/Dialog";
import { WidgetContext } from "~/components/Widget.context";
import { PlotExportContext } from "~/components/General/Table/Chart/ExploreExport";
import { JourneyDestination } from "~/components/General/Table/Chart/JourneyDestination";
import type { JourneyEntry } from "~/components/General/Table/Chart/JourneyEntryContext";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import { income, ratios, news, price, fred } from "~/lib/exploration/journey/mappings";
import { createSelection } from "~/lib/exploration/selection";
import type { Selection } from "~/lib/exploration/journey/types";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import { useAuthStore } from "~/lib/state/auth";
import { useAppStore } from "~/lib/state/app";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";

// jsdom supplies no chart layout dimensions. Exercise the actual editor and plotted series.
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: forwardRef((props: any, ref) => {
    useImperativeHandle(ref, () => ({ navigate: vi.fn() }));
    useEffect(() => props.onResize?.({ width: 800, height: 500 }), []);
    return (
      <output data-testid="projected-series"
        data-x-type={[props.options.xAxis].flat()[0]?.type}
        data-y-type={[props.options.yAxis].flat()[0]?.type}>
        {JSON.stringify(props.options.series)}
      </output>
    );
  }),
}));
vi.unmock("ag-grid-community");
vi.unmock("~/components/General/Table/hooks");
ModuleRegistry.registerModules([AllCommunityModule]);
const widgets = JSON.parse(readFileSync("../../../contracts/widgets.json", "utf8"));
const source = {
  url: "https://desk.test/data",
  id: "installed",
  name: "Installed",
  widgets,
  endpointHeaders: null,
};
const context = {
  catalog: installedCatalog(source, () => ({ available: true, discoverable: true })),
  accessRevision: "grant",
  localAccess: {},
};
const day = mark.period.start!;
const revision = "2026-02-01T10:00:00Z";
const agency = "Board of Governors of the Federal Reserve System (US)";
function response(id: string, url: string) {
  const params = new URL(url).searchParams;
  const query = Object.fromEntries(
    Array.from(params, ([k, v]) => [
      k,
      k === "use_cache" ? v === "true" : ["page", "limit"].includes(k) ? Number(v) : v,
    ]),
  );
  delete query.provider;
  const field =
    id === fred
      ? "DFII10"
      : id === price
        ? "close"
        : id === ratios
          ? "asset_turnover"
          : "revenue";
  const dateField = [price, fred].includes(id as typeof price)
    ? "date"
    : "period_ending";
  const row =
    id === news
      ? {
          symbol: "MSFT",
          date: day + "T09:00:00Z",
          title: "Quarterly filing",
          content_status: "metadata_only",
        }
      : { [dateField]: day, ...(id !== fred && { symbol: "MSFT" }), [field]: 7 };
  const meta = {
    schema_version: 1,
    dataset: id === fred ? "economy.fred_series" : widgets[id].endpoint.slice(8),
    provider: id === fred ? "fred" : "fmp",
    retrieved_at: revision,
    source: {
      endpoint:
        id === news
          ? "news/stock"
          : id === ratios
            ? "ratios"
            : id === price
              ? "historical-price-eod/full"
              : id === fred
                ? "series/observations"
                : "income-statement",
    },
    effective_query: query,
    observation_date_field: dateField,
    fields: {
      [field]: {
        definition: "Test measure",
        unit: "fraction",
        scale: 1,
        observation_date_field: dateField,
        value_origin: "provider_calculation",
        effective_frequency: "Daily",
        source: id === fred ? "fred" : "fmp",
      },
    },
    bounds: {
      returned_count: 1,
      requested_limit: query.limit,
      effective_limit: query.limit,
      completeness: "unknown",
    },
    ...(id === income && {
      statement_provenance: {
        version: 1,
        rows: [
          {
            row_index: 0,
            source_ordinal: 0,
            period_end: day,
            fiscal_year: 2025,
            fiscal_period: "FY",
            requested_frequency: query.period,
          },
        ],
      },
    }),
  };
  return Response.json({
    results: [row],
    extra: { results_metadata: { __qopenbb_financial__: meta } },
  });
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function mount(id: string, historical = false, failFirst = false) {
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  const write = vi.spyOn(useAppStore.getState(), "updateWidget");
  const fetcher = vi.fn(async (url: string) => response(id, String(url)));
  if (failFirst) fetcher.mockRejectedValueOnce(new Error("network"));
  vi.stubGlobal("fetch", fetcher);
  const opening = {
    ...mark,
    field: id === fred ? "DFII10" : "close",
    stamp: { ...mark.stamp, cutoff: historical ? day : null },
    subject:
      id === fred
        ? {
            kind: "series" as const,
            seriesKey: "DFII10",
            institution: agency,
            dataset: "FRED",
          }
        : mark.subject,
    inputs: { period: "annual" as const, limit: 5 },
  };
  const planner = createTransfer(() => context);
  const choice = planner.discover(opening).find((c) => c.destination === id)!;
  const preview = planner.preview(opening, choice, {});
  if (!preview.ok) throw Error(preview.reason);
  const plan = planner.confirm(preview.value);
  if (!plan.ok) throw Error(plan.reason);
  let live: Selection = opening;
  const entry = {
    selection: opening,
    readOpening: () => live,
    frame: {
      selection: { rows: [] },
      research: { authorize: async () => true, signal: new AbortController().signal },
    },
  } as unknown as JourneyEntry;
  const dialog = document.createElement("dialog");
  dialog.open = true;
  document.body.append(dialog);
  render(
    <OverlayContainerContext.Provider value={dialog}>
      <WidgetContext.Provider
        value={{
          widget: {
            id: "monitor",
            name: "Monitor",
            type: "table",
            sourceId: "installed",
          },
        }}
      >
        <PlotExportContext.Provider
          value={{ run: vi.fn(), signal: new AbortController().signal }}
        >
          <JourneyDestination
            entry={entry}
            tree={{ activeId: "branch", rootId: "root", steps: new Map() }}
            plan={plan.value}
            readContext={() => context}
          />
        </PlotExportContext.Provider>
      </WidgetContext.Provider>
    </OverlayContainerContext.Provider>,
    { container: dialog },
  );
  return {
    write,
    fetcher,
    switchSource: () => {
      live = { ...opening, subject: { ...mark.subject, symbol: "AAPL" } };
    },
  };
}
it.each([income, ratios, price, fred])(
  "renders the checked %s response with isolated native controls",
  async (id) => {
    const { write, fetcher } = mount(id);
    const grid = await screen.findByRole("grid");
    expect(grid).toBeVisible();
    const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
    expect(api.getGridOption("suppressCsvExport")).toBe(true);
    expect(api.getGridOption("suppressExcelExport")).toBe(true);
    expect(screen.getByRole("button", { name: "Open chart editor" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Inspect observations" })).toBeVisible();
    if (id === income) {
      fireEvent.click(screen.getByRole("button", { name: "Inspect observations" }));
      const inspector = await screen.findByRole("dialog", {
        name: "Observation evidence",
      });
      expect(inspector.closest("dialog[open]")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Edit widget inputs" }));
    if (id === income || id === ratios) {
      fireEvent.change(screen.getByRole("combobox", { name: "Period" }), {
        target: { value: "quarter" },
      });
      fireEvent.change(screen.getByRole("spinbutton", { name: "Limit" }), {
        target: { value: "3" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Confirm and open" }));
      expect(await screen.findByRole("grid")).toBeVisible();
      const actual = new URL(fetcher.mock.calls.at(-1)![0]);
      expect(actual.searchParams.get("period")).toBe("quarter");
      expect(actual.searchParams.get("limit")).toBe("3");
    }
    expect(write).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /download|export/i })).toBeNull();
  },
);
it("isolates native Income chart controls from an enclosing export grant", async () => {
  mount(income);
  fireEvent.click(await screen.findByRole("button", { name: "Open chart editor" }));
  await screen.findByText("1 included · 0 excluded");
  expect(screen.queryByRole("button", { name: /export|download/i })).toBeNull();
});

it("opens the document browser only in a separately authorized current view", async () => {
  const { write, fetcher } = mount(news, true);
  expect(screen.getByText(/Historical values are withheld/)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Open separate current-data view" }),
  );
  const article = await screen.findByRole("button", { name: /Quarterly filing/ });
  fireEvent.click(article);
  expect(screen.getByRole("region", { name: "Document detail" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Return to historical view" }));
  await waitFor(() => expect(screen.queryByText(/Quarterly filing/)).toBeNull());
  expect(write).not.toHaveBeenCalled();
});

it("retries and edits the frozen listing after the monitor changes", async () => {
  const { fetcher, switchSource } = mount(income, false, true);
  const retry = await screen.findByRole("button", { name: "Retry" });
  switchSource();
  fireEvent.click(retry);
  expect(await screen.findByRole("grid")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit widget inputs" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "Limit" }), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Confirm and open" }));
  expect(await screen.findByRole("grid")).toBeVisible();
  expect(
    fetcher.mock.calls.map(([url]) => new URL(url).searchParams.get("symbol")),
  ).toEqual(["MSFT", "MSFT", "MSFT"]);
});

it("traverses the acquired MSFT revenue editor and evidence, retains Ratios as a sibling and reviews changed receipts", async () => {
  const { default: Session } = await import(
    "~/components/General/Table/Chart/JourneySession"
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const origin = {
    id: "monitor",
    type: "table",
    widgetId: "qopenbb_market_monitor",
    sourceId: "installed",
  } as const;
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({ items: { desk: { data: { widgets: [origin] } } } as never });
  const desk = crypto.randomUUID();
  const root = {
    isRoot: true,
    isFolder: true,
    index: crypto.randomUUID(),
    children: [],
    data: { name: "root" },
  };
  const remote: Record<string, any> = {
    [root.index]: { creator: true, is_shared: false, content: root },
  };
  useAppStore.setState({
    items: { [root.index]: root, [desk]: { data: { widgets: [origin] } } } as never,
  });
  const dashboardApi = await import("~/api/dashboard.api");
  vi.spyOn(dashboardApi, "getOwnedDashboards").mockImplementation(
    async () => ({ owned: structuredClone(remote) }) as never,
  );
  let lostAcknowledgement = true;
  const post = vi
    .spyOn(dashboardApi, "postDashboards")
    .mockImplementation(async (items) => {
      for (const [id, item] of Object.entries(items))
        remote[id] = { creator: true, is_shared: false, content: item };
      if (lostAcknowledgement) {
        lostAcknowledgement = false;
        throw Error("Confirmation interrupted.");
      }
      return { success: true } as never;
    });
  const keyboard = userEvent.setup();
  let changed = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith("/resolve"))
      return Response.json({
        schema_version: "monitor-v1",
        guide_sha256:
          "6f97f8128606b7e8d2eb82da5992c9766a1e6eefe9039ae63c8423dac539c108",
        candidates: [
          {
            kind: "listing",
            provider: "fmp",
            key: "fmp:NASDAQ:MSFT:USD:common",
            identifier: "MSFT",
            ticker: "MSFT",
            issuer: "Microsoft",
            exchange: "NASDAQ",
            currency: "USD",
            instrument_type: "stock",
            share_class: "common",
            exposure: "equity",
          },
        ],
      });
    const id = url.includes("ratios") ? ratios : income;
    const value = response(id, String(url));
    if (id !== income) return value;
    const body = await value.json();
    const meta = body.extra.results_metadata.__qopenbb_financial__;
    meta.bounds.returned_count = 2;
    const prior = "2024-06-30";
    meta.statement_provenance.rows.push({
      ...meta.statement_provenance.rows[0],
      row_index: 1,
      source_ordinal: 1,
      period_end: prior,
      fiscal_year: 2024,
    });
    body.results.push({ ...body.results[0], period_ending: prior, revenue: 3 });
    if (changed) {
      body.results[0].revenue += 1000;
      meta.retrieved_at = "2026-02-02T10:00:00Z";
    }
    return Response.json(body);
  });
  vi.stubGlobal("fetch", fetcher);
  const prices = mark.rows.map(ref => ({...ref, dataset: "prices", field: "close"}));
  const opening = {
    ...mark,
    origin: "watchlist-row" as const,
    field: "close",
    rows: prices,
    inputs: { period: "annual" as const, limit: 5 },
    stamp: { ...mark.stamp, dataset: "prices", rows: prices, cutoff: day },
  };
  const entry = {
    selection: opening,
    focus: { kind: "heading" },
    readOpening: () => opening,
    source: {
      widget: origin.widgetId,
      role: "equities",
      instrument: mark.subject.listingId,
      comparison: null,
      start: day,
      end: day,
      cutoff: day,
    },
    origin: { dashboard: desk, tab: "equities", widget: "monitor" },
    trigger: document.createElement("button"),
    restore: vi.fn(),
    frame: {
      selection: createSelection({revision: prices[0].revision, bindings: [], rowIds: prices.map((r) => r.rowId), rows: prices.map((ref) => ({ ref, amount: "9", sourceLink: "#origin" }))}),
      research: { signal: new AbortController().signal, authorize: async () => true },
    },
  } as unknown as JourneyEntry;
  const mounted = render(
    <WidgetContext.Provider
      value={{ widget: origin, activeDashboardId: desk } as never}
    >
      <Session entry={entry} close={vi.fn()} />
    </WidgetContext.Provider>,
  );
  async function press(name: string | RegExp) {
    const control = await screen.findByRole("button", { name }, { timeout: 4000 });
    control.focus();
    await keyboard.keyboard("{Enter}");
  }
  async function switchBranch(label: RegExp) {
    const select = await screen.findByRole("combobox", {name: "Branches"});
    const option = within(select).getByRole("option", {name: label});
    await keyboard.selectOptions(select, option);
  }
  async function choose(label: string) {
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: label } });
    fireEvent.keyDown(search, { key: "Enter" });
    await press("Confirm and open");
  }
  await press("Add data");
  await choose("Income");
  expect(await screen.findByText(/Historical values are withheld/)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
  await press("Open separate current-data view");
  await press("Add data");
  await choose("chart-editor");
  await screen.findByRole("button", { name: "Add data" });
  await waitFor(() =>
    expect(screen.getByTestId("projected-series")).toHaveTextContent("revenue"),
    { timeout: 5000 },
  );
  const renderedChart = () => screen.getByTestId("projected-series");
  await press("Grouped Column");
  await waitFor(() => expect(renderedChart()).toHaveAttribute("data-x-type", "category"));
  await press("Grouped Bar");
  await waitFor(() => expect(renderedChart()).toHaveAttribute("data-y-type", "category"));
  expect(renderedChart()).toHaveAttribute("data-x-type", "value");
  await press("Grouped Column");
  await waitFor(() => expect(renderedChart()).toHaveAttribute("data-x-type", "category"));
  await press("Grouped Bar");
  await screen.findByRole("button", { name: "Grouped Bar. Selected" });
  const grid = await screen.findByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  act(() =>
    api.setFilterModel({ period: { filterType: "text", type: "equals", filter: day } }),
  );
  fireEvent.change(screen.getByLabelText("start"), { target: { value: "2020-01-01" } });
  const selectedGrid = await screen.findByRole("grid");
  const cell = await waitFor(() => {
    const node = selectedGrid.querySelector<HTMLElement>('[row-id] [role="gridcell"]');
    expect(node).toBeTruthy();
    return node!;
  });
  fireEvent.keyDown(cell, { key: "Enter" });
  const branch = await screen.findByRole("button", {
    name: "Add data",
  });
  branch.focus();
  screen.getByRole("dialog", { name: "Temporary investigation" }).scrollTop = 90;
  await press("Add data");
  await choose("dated-evidence");
  expect(
    await screen.findByRole("table", { name: "Selected source observations" }),
  ).toHaveTextContent("revenue");
  expect(
    screen.getByRole("table", { name: "Selected source observations" }),
  ).not.toHaveTextContent("2024-06-30");
  await press("Back");
  const start = await screen.findByLabelText("start");
  expect(start).toHaveValue("2020-01-01");
  await screen.findByRole("button", { name: "Grouped Bar. Selected" });
  const restored = await screen.findByRole("grid");
  const restoredApi = getGridApi(
    restored.closest("[grid-id]")!.getAttribute("grid-id")!,
  )!;
  await waitFor(() =>
    expect(restoredApi.getFilterModel()).toMatchObject({ period: { filter: day } }),
  );
  await waitFor(() =>
    expect(restoredApi.getSelectedRows().map((r) => r.period)).toEqual([day]),
  );
  expect(
    screen.getByRole("dialog", { name: "Temporary investigation" }).scrollTop,
  ).toBe(90);
  expect(
    await screen.findByRole("button", { name: "Add data" }),
  ).toHaveFocus();
  const nonfirst = restored.querySelector<HTMLElement>(
    '[role="gridcell"][col-id="instrument"]',
  )!;
  nonfirst.focus();
  const row = nonfirst.closest("[row-id]")!.getAttribute("row-id");
  await press("Minimize");
  expect(screen.getByRole("button", { name: "Reopen investigation" })).toHaveFocus();
  await press("Reopen investigation");
  const gridAfterReopen = await screen.findByRole("grid");
  await waitFor(() => {
    const focused = document.activeElement;
    expect(gridAfterReopen).toContainElement(focused as HTMLElement);
    expect(focused).toHaveAttribute("col-id", "instrument");
    expect(focused?.closest("[row-id]")).toHaveAttribute("row-id", row);
  });
  await press("Back");
  await press("Add data");
  await choose("ratios");
  expect(await screen.findByRole("grid")).toBeVisible();
  await switchBranch(/^revenue/);
  expect(await screen.findByLabelText("start")).toHaveValue("2020-01-01");
  await press("Save personal investigation");
  expect(await screen.findByText("Confirmation interrupted.")).toBeVisible();
  expect(screen.getByLabelText("start")).toHaveValue("2020-01-01");
  await press("Save personal investigation");
  const link = await screen.findByRole("link", { name: "Open personal copy" });
  const id = link.getAttribute("href")!.split("/").pop()!;
  const persisted = remote[id].content.data.widgets[0];
  const recipe = persisted.storage.investigation;
  expect(recipe.version).toBe(2);
  expect(recipe.steps).toHaveLength(6);
  expect(
    recipe.steps.find((s: any) => s.id === recipe.activeId).snapshot,
  ).toMatchObject({ chart: "groupedBar", window: { start: "2020-01-01" } });
  expect(JSON.stringify(recipe)).not.toContain('"rows"');
  expect(post).toHaveBeenCalledTimes(1);
  await press("Forward");
  expect(
    await screen.findByRole("table", { name: "Selected source observations" }),
  ).toBeVisible();
  changed = true;
  await press("Back");
  expect(await screen.findByText(/Source observations changed/)).toBeVisible();
  expect(screen.queryByLabelText("start")).toBeNull();
  await press("Back");
  await press("Use reviewed observations");
  expect(await screen.findByRole("grid")).toBeVisible();
  await switchBranch(/^revenue/);
  expect(await screen.findByText(/Source observations changed/)).toBeVisible();
  expect(screen.queryByLabelText("start")).toBeNull();
  mounted.unmount();
  useAuthStore.setState({ user: { uuid: "owner", token: "fresh" } as never });
  const { ExploreCopy } = await import("~/components/General/Table/Chart/ExploreCopy");
  const { MemoryRouter } = await import("react-router-dom");
  const { TabContext } = await import("~/lib/contexts/TabContext");
  render(
    <MemoryRouter>
      <TabContext.Provider value={{ tabId: id } as never}>
        <WidgetContext.Provider value={{ widget: persisted } as never}>
          <ExploreCopy />
        </WidgetContext.Provider>
      </TabContext.Provider>
    </MemoryRouter>,
  );
  await press("Reopen investigation");
  await press("Use reviewed observations");
  await press("Use reviewed observations");
  expect(await screen.findByLabelText("start")).toHaveValue("2020-01-01");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Grouped Bar. Selected" })).toBeVisible(),
  );
  await waitFor(() => expect(screen.getByTestId("projected-series")).toHaveTextContent("1007"));
  expect(screen.queryByRole("button", { name: "Monitor companions" })).toBeNull();
  expect(screen.queryByRole("button", {name:"Add data"})).toBeNull();
  act(() =>
    useBackendConnectorStore.setState({
      apiSources: [
        {
          ...source,
          widgets: {
            ...source.widgets,
            [income]: { ...widgets[income], disabled: true },
          },
        },
      ],
    }),
  );
  expect(
    await screen.findByText("This investigation step is unavailable."),
  ).toBeVisible();
  await switchBranch(/^equity_fundamental_ratios/);
  expect(await screen.findByRole("grid")).toBeVisible();
}, 30000);

it("retains a checked derived mark after Back and Minimize and branches with its proof", async () => {
  const { default: Session } = await import(
    "~/components/General/Table/Chart/JourneySession"
  );
  const { useJourneyWorkspace } = await import(
    "~/components/General/Table/Chart/JourneyWorkspace"
  );
  const { createSelection } = await import("~/lib/exploration/selection");
  const { captureRows } = await import("~/lib/exploration/journey/capture");
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const origin = {
    id: "monitor",
    type: "table",
    widgetId: "qopenbb_market_monitor",
    sourceId: "installed",
  } as const;
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({ items: { desk: { data: { widgets: [origin] } } } as never });
  const first = mark.rows[0];
  const refs = [first, { ...first, rowId: "prior", period: "2024-06-30" }] as const;
  const rows = refs.map((ref, i) => ({
    ref,
    amount: String(i + 1),
    sourceLink: "https://source.example/" + i,
  }));
  const method = { id: "difference", digest: "edition-digest" };
  const proof = {
    markId: "checked-difference",
    method,
    methodLink: "/methods",
    inputs: rows,
    formula: "a - b",
    substitution: "1 - 2",
    result: "-1",
    check: "passed" as const,
  };
  const projection = createSelection({
    revision: first.revision,
    rows,
    rowIds: refs.map((r) => r.rowId),
    bindings: [{ markId: proof.markId, refs, method }],
    derivations: [proof],
  });
  if (projection.status !== "ready") throw Error(projection.reason);
  const inspected = projection.inspect({
    kind: "inspect",
    revision: projection.revision,
    markId: proof.markId,
  });
  if (inspected.status !== "ready") throw Error(inspected.reason);
  const captured = captureRows(
    "mark",
    mark.subject,
    refs,
    { period: "annual", limit: 5 },
    { kind: "mark", key: proof.markId },
  )!;
  const entry = {
    ...captured,
    readOpening: () => captured.selection,
    source: { widget: origin.widgetId },
    origin: { dashboard: "desk", tab: "equities", widget: "monitor" },
    trigger: document.createElement("button"),
    restore: vi.fn(),
    frame: {
      selection: { ...projection, inspector: inspected },
      research: { signal: new AbortController().signal, authorize: async () => true },
    },
  } as unknown as JourneyEntry;
  function InspectDestination() {
    const page = useJourneyWorkspace()!.page!;
    return (
      <output data-testid="received-mark">
        {JSON.stringify([
          page.plan.source.origin,
          page.view?.inspector?.binding,
          page.view?.inspector?.derivation,
        ])}
      </output>
    );
  }
  render(
    <WidgetContext.Provider
      value={{ widget: origin, activeDashboardId: "desk" } as never}
    >
      <Session
        entry={entry}
        close={vi.fn()}
        renderDestination={() => <InspectDestination />}
      />
    </WidgetContext.Provider>,
  );
  async function press(name: string) {
    fireEvent.click(await screen.findByRole("button", { name }));
  }
  async function choose(label: string) {
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: label } });
    fireEvent.keyDown(search, { key: "Enter" });
    await press("Confirm and open");
  }
  await press("Add data");
  await choose("chart-editor");
  await press("Add data");
  await choose("dated-evidence");
  await screen.findByRole("table", { name: "Selected source observations" });
  await press("Add data");
  await choose("ratios");
  expect(JSON.parse((await screen.findByTestId("received-mark")).textContent!)).toEqual(
    ["mark", inspected.binding, proof],
  );
  await press("Back");
  await press("Back");
  expect(await screen.findByText("Check passed")).toBeVisible();
  await press("Minimize");
  await press("Reopen investigation");
  expect(await screen.findByText("Check passed")).toBeVisible();
  await press("Add data");
  await choose("ratios");
  expect(JSON.parse((await screen.findByTestId("received-mark")).textContent!)).toEqual(
    ["mark", inspected.binding, proof],
  );
}, 30000);

it("follows the monitor with isolated native receipts and keeps the parked MSFT branch through AAPL and pending detach", async () => {
  const { within } = await import("@testing-library/react");
  const { FollowMonitor, origin, resolveFixture } = await import("./follow-monitor");
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({
    items: { desk: { data: { widgets: [origin] } } } as never,
  });
  const held: (() => void)[] = [];
  let delayMSFT = true;
  let appleNewsReads = 0;
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/resolve")) return resolveFixture(init);
    const parsed = new URL(url);
    const symbol = parsed.searchParams.get("symbol");
    const id = parsed.pathname.endsWith("/news/company")
      ? news
      : parsed.pathname.endsWith("/income")
        ? income
        : price;
    const body = await response(id, url).json();
    body.results[0].symbol = symbol;
    if (id === news) {
      body.results[0].title = symbol + " filing";
      if (symbol === "AAPL" && ++appleNewsReads > 1)
        body.extra.results_metadata.__qopenbb_financial__.retrieved_at = "2026-02-01T10:01:00Z";
    }
    if (id === price) body.results[0].close = symbol === "AAPL" ? 37 : 17;
    if (id !== income && symbol === "MSFT" && delayMSFT)
      await new Promise<void>((resolve) => held.push(resolve));
    return Response.json(body);
  });
  vi.stubGlobal("fetch", fetcher);
  const write = vi.spyOn(useAppStore.getState(), "updateWidget");
  render(<FollowMonitor />);
  async function press(name: string) {
    fireEvent.click(await screen.findByRole("button", { name }));
  }
  await press("Explore selected listing");
  await press("Add data");
  const search = await screen.findByRole("searchbox");
  fireEvent.change(search, { target: { value: "Income" } });
  fireEvent.keyDown(search, { key: "Enter" });
  fireEvent.change(await screen.findByRole("spinbutton", { name: "Limit" }), {
    target: { value: "5" },
  });
  await press("Confirm and open");
  await press("Open separate current-data view");
  await screen.findByRole("grid");
  await press("Monitor companions");
  const historical = within(
    await screen.findByRole("region", { name: "Historical companion" }),
  );
  const articles = within(
    screen.getByRole("region", { name: "Company News companion" }),
  );
  expect(held).toHaveLength(0);
  expect(historical.getByText(/interval 1d/)).toBeVisible();
  await press("Link current-data Historical");
  await press("Link current-data Company News");
  await waitFor(() => expect(held).toHaveLength(2));
  await press("AAPL");
  expect(await historical.findByRole("grid")).toBeVisible();
  await waitFor(() =>
    expect(historical.getByRole("gridcell", { name: "37" })).toBeVisible(),
  );
  expect(
    await articles.findByRole("button", { name: /AAPL filing/ }),
  ).toBeVisible();
  expect(historical.getByRole("heading")).toHaveTextContent("AAPL");
  await act(async () => held.splice(0).forEach((f) => f()));
  expect(historical.queryByText("17")).toBeNull();
  expect(articles.queryByRole("button", { name: /MSFT filing/ })).toBeNull();
  await press("MSFT");
  await waitFor(() => expect(held).toHaveLength(2));
  expect(articles.queryByRole("button", { name: /AAPL filing/ })).toBeNull();
  await press("Detach Company News");
  expect(
    await articles.findByRole("button", { name: /AAPL filing/ }),
  ).toBeVisible();
  expect(articles.getByRole("heading")).toHaveTextContent("AAPL");
  expect(appleNewsReads).toBe(2);
  expect(articles.getByText(/Current provider edition/)).toHaveTextContent(revision);
  delayMSFT = false;
  await act(async () => held.splice(0).forEach((f) => f()));
  await waitFor(() =>
    expect(historical.getByRole("gridcell", { name: "17" })).toBeVisible(),
  );
  expect(articles.queryByRole("button", { name: /MSFT filing/ })).toBeNull();
  await press("Reopen investigation");
  expect(
    await screen.findByRole("heading", { name: /MSFT.*revenue/i }),
  ).toBeVisible();
  await press("Return to source");
  expect(
    screen.queryByRole("region", { name: "Monitor companions" }),
  ).toBeNull();
  expect(write).not.toHaveBeenCalled();
}, 30000);

it.each(["logout", "origin removal"])("disposes pending Follow work on %s", async reason => {
  const { FollowMonitor, origin, resolveFixture } = await import("./follow-monitor");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({ items: { desk: { data: { widgets: [origin] } } } as never });
  const held: (() => void)[] = [];
  let signal: AbortSignal | undefined;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/resolve")) return resolveFixture(init);
    signal = init.signal ?? undefined;
    await new Promise<void>(resolve => held.push(resolve));
    return response(price, url);
  });
  render(<FollowMonitor />);
  async function press(name: string) { fireEvent.click(await screen.findByRole("button", {name})); }
  await press("Explore selected listing");
  await press("Monitor companions");
  await press("Link current-data Historical");
  await waitFor(() => expect(held).toHaveLength(1));
  act(() => {
    if (reason === "logout") useAuthStore.setState({user: null} as never);
    else useAppStore.setState({items: {desk: {data: { widgets: [] }}} as never});
  });
  expect(screen.queryByRole("region", {name:"Monitor companions"})).toBeNull();
  expect(signal?.aborted).toBe(true);
  await act(async () => held.forEach(f => f()));
  expect(screen.queryByRole("grid")).toBeNull();
});

it("withholds a different listing's news and leaves a detached never-confirmed view unselected", async () => {
  const { FollowMonitor, origin, resolveFixture } = await import("./follow-monitor");
  const { within } = await import("@testing-library/react");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({ items: { desk: { data: { widgets: [origin] } } } as never });
  let queries = 0;
  let ambiguous = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/resolve")) return resolveFixture(init, ambiguous);
    queries++;
    const body = await response(news, url).json();
    body.results[0].symbol = "AAPL";
    return Response.json(body);
  });
  render(<FollowMonitor />);
  async function press(name: string) { fireEvent.click(await screen.findByRole("button", {name})); }
  await press("Explore selected listing");
  await press("Monitor companions");
  await press("Link current-data Company News");
  const articles = within(screen.getByRole("region", {name:"Company News companion"}));
  expect(await articles.findByText(/response could not be verified/)).toBeVisible();
  await press("Detach Company News");
  expect(articles.getByRole("heading")).toHaveTextContent("Unselected");
  ambiguous = true;
  await press("AAPL");
  await press("Link current-data Historical");
  await waitFor(() => expect(screen.getByRole("region", {name:"Historical companion"})).toHaveTextContent("Waiting for a verified monitor listing"));
  expect(queries).toBe(1);
  expect(articles.queryByText(/Quarterly filing/)).toBeNull();
});

it.each(["denied", "pending"])("purges revoked native News when the next member request is %s at detach", async next => {
  const { FollowMonitor, origin, resolveFixture } = await import("./follow-monitor");
  const { within } = await import("@testing-library/react");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({ items: { desk: { data: { widgets: [origin] } } } as never });
  const reply = Promise.withResolvers<Response>();
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/resolve")) return resolveFixture(init);
    const symbol = new URL(url).searchParams.get("symbol")!;
    calls.push(symbol);
    if (calls.length === 1) return response(news, url);
    if (symbol === "AAPL" && next === "pending") return reply.promise;
    return new Response(null, {status: 403});
  });
  render(<FollowMonitor />);
  async function press(name: string) { fireEvent.click(await screen.findByRole("button", {name})); }
  await press("Explore selected listing");
  await press("Monitor companions");
  await press("Link current-data Company News");
  const articles = within(screen.getByRole("region", {name:"Company News companion"}));
  expect(await articles.findByRole("button", {name:/Quarterly filing/})).toBeVisible();
  await press("AAPL");
  await waitFor(() => expect(calls).toEqual(["MSFT","AAPL"]));
  if (next === "denied") await articles.findByText(/Access to these observations is unavailable/);
  await press("Detach Company News");
  if (next === "pending") await waitFor(() => expect(calls).toEqual(["MSFT","AAPL","MSFT"]));
  await act(async () => reply.resolve(new Response(null, {status:403})));
  await waitFor(() => expect(articles.queryByText("Checking retained selection…")).toBeNull());
  expect(articles.getByRole("heading")).toHaveTextContent("Unselected");
  expect(articles.queryByRole("button", {name:/Quarterly filing/})).toBeNull();
});

it("opens a private version 1 widget at its original dashboard after a new login and refuses a shared record", async () => {
  const { ExploreCopy } = await import("~/components/General/Table/Chart/ExploreCopy");
  const { MemoryRouter, useLocation } = await import("react-router-dom");
  const { TabContext } = await import("~/lib/contexts/TabContext");
  const api = await import("~/api/dashboard.api");
  const dashboard = crypto.randomUUID(), id = crypto.randomUUID();
  const recipe = {version:1, origin:{dashboard,tab:"Income",widget:"source"},source:{widget:fred,symbol:"DFII10",start:null,end:null,cutoff:day},chart:{family:"line",columns:["period","b".repeat(64)],filters:[]},coverage:{digest:"a".repeat(64),count:1,start:day,end:day}};
  const widget = {widgetId:"qopenbb_personal_investigation",storage:{investigation:recipe}};
  const item = {creator:true,is_shared:true,content:{index:id,data:{type:"custom",widgets:[widget]}}};
  vi.spyOn(api,"getOwnedDashboards").mockImplementation(async()=>({owned:{[id]:item}}) as never);
  useAuthStore.setState({user:{uuid:"owner",token:"fresh"} as never});
  function Location() {
    const location = useLocation();
    return <output data-testid="destination">{JSON.stringify([location.pathname,location.search,location.state])}</output>;
  }
  render(<MemoryRouter><TabContext.Provider value={{tabId:id} as never}><WidgetContext.Provider value={{widget} as never}><ExploreCopy/><Location/></WidgetContext.Provider></TabContext.Provider></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Reopen investigation"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("unavailable");
  item.is_shared=false;
  fireEvent.click(screen.getByRole("button",{name:"Reopen investigation"}));
  await waitFor(()=>expect(screen.getByTestId("destination")).toHaveTextContent(JSON.stringify([`/app/${dashboard}`,"?tab=Income",{personal:id,widget:"source"}])));
});
