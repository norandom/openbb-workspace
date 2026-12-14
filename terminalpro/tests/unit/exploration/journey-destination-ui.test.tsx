import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { afterEach, expect, it, vi } from "vitest";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { OverlayContainerContext } from "~/components/ds/dialogs/Dialog";
import { WidgetContext } from "~/components/Widget.context";
import { JourneyDestination } from "~/components/General/Table/Chart/JourneyDestination";
import type { JourneyEntry } from "~/components/General/Table/Chart/JourneyEntryContext";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import { income, ratios, news, price, fred } from "~/lib/exploration/journey/mappings";
import type { Selection } from "~/lib/exploration/journey/types";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import { useAuthStore } from "~/lib/state/auth";
import { useAppStore } from "~/lib/state/app";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";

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
        <JourneyDestination
          entry={entry}
          tree={{ activeId: "branch", rootId: "root", steps: new Map() }}
          plan={plan.value}
          readContext={() => context}
        />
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
it.each([
  income,
  ratios,
  price,
  fred,
])("renders the checked %s response with isolated native controls", async (id) => {
  const { write, fetcher } = mount(id);
  expect(await screen.findByRole("grid")).toBeVisible();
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
