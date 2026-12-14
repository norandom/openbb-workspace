import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { beforeAll, expect, it, vi } from "vitest";
import {
  mark,
  watchlist as sample,
} from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { createParamDefs } from "~/lib/utils/widgetParams";
import { createSelection } from "~/lib/exploration/selection";
import { JourneyHost } from "~/components/General/Table/Chart/JourneyHost";
import { ExploreEntry } from "~/components/General/Table/Chart/ExploreEntry";
import type { ResearchAccess } from "~/lib/exploration/research";
import type { Selection } from "~/lib/exploration/journey/types";
import type { JourneyDestinationProps } from "~/components/General/Table/Chart/JourneyHost";
import { SlotContext, Surface } from "~/components/Widgets/Monitor/Surface";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { app } from "../monitor/app";
import {
  fred,
  income,
  isNative,
  news,
  price,
  ratios,
  validDefinition,
} from "~/lib/exploration/journey/mappings";
import { useAuthStore } from "~/lib/state/auth";
import { usePermissionsStore } from "~/lib/state/permissions";

import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { useAppStore } from "~/lib/state/app";
import { installedCatalog } from "~/lib/exploration/journey/catalog";

vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({ tabId: "desk", currentTab: "equities" }),
}));
vi.mock("~/lib/exploration/usePersonalReplay", () => ({
  usePersonalReplay: () => ({}),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

const symbol = "fmp:NASDAQ:MSFT:USD:common";
const ref = {
  ...mark.rows[0],
  source: "fmp",
  dataset: "prices",
  field: "close",
  instrument: symbol,
};
const watchlist = {
  ...sample,
  subject: { ...sample.subject, listingId: symbol },
  rows: [ref],
  stamp: { ...sample.stamp, revision: "edition", rows: [ref] },
};
const shell = vi.hoisted(() => ({
  widget: { id: "origin", widgetId: "qopenbb_market_monitor", sourceId: "backend" },
  activeDashboardId: "desk",
  uuid: "origin",
  isShared: false,
}));
vi.mock("~/components/Widget.context", () => ({ useWidgetContext: () => shell }));
vi.mock("~/components/General/Table/Chart/Explore", () => ({ Explore: () => null }));
vi.mock("~/components/General/Table/Chart/ExploreResearchWidget", () => ({
  ExploreResearchWidget: () => null,
}));
vi.mock("~/components/General/Table/Chart/ExploreTable", async () => {
  const { useContext } = await import("react");
  const { JourneyEditorContext } = await import("~/components/General/Table/Chart/JourneyEditor");
  const { useJourneyBranch } = await import("~/components/General/Table/Chart/JourneyBranch");
  return { ExploreTable: () => {
    const editor = useContext(JourneyEditorContext)!;
    const branch = useJourneyBranch()!;
    return <button onClick={() => branch(editor.source)}>Add data</button>;
  } };
});
const catalog = JSON.parse(readFileSync("../../../contracts/widgets.json", "utf8"));
const ids = [income, ratios, price, news, fred];
const widgets = Object.fromEntries(
  [...ids, shell.widget.widgetId].map((id) => [
    id,
    { ...catalog[id], params: createParamDefs(catalog[id]) },
  ]),
);
const source = {
  id: "backend",
  url: "http://data",
  name: "Installed",
  widgets,
  status: "success" as const,
  endpointHeaders: null,
};
const allowed = () => ({ discoverable: true, available: true });
it("recognizes all installed definitions after Workspace parameter normalization", () => {
  const definitions = installedCatalog(source, allowed);
  expect(definitions.map((d) => d.id).sort()).toEqual([...ids].sort());
  expect(definitions.every((d) => isNative(d.id) && validDefinition(d.id, d))).toBe(
    true,
  );
});
const rows = [{ ref, amount: "1", sourceLink: "https://example.test/row" }];
const view = createSelection({
  revision: "edition",
  rows,
  rowIds: [ref.rowId],
  bindings: [],
});
function MountedMonitor({
  restore,
  research,
  selection = watchlist,
}: {
  restore: () => void;
  research?: ResearchAccess;
  selection?: Selection;
}) {
  if (view.status !== "ready") throw Error(view.reason);
  const slot = {
    active: {
      widget_id: "origin",
      role: "equities",
      view: {
        ...app.tabs["02-equities"].layout[0].state.storage.monitor.view,
        selected: symbol,
        members: [symbol],
        active: [symbol],
      },
    },
    state: { window: { start: ref.period, end: ref.period, cutoff: ref.period } },
  } as unknown as MonitorSlot;
  return (
    <SlotContext.Provider value={slot}>
      <Surface
        instanceId="origin"
        rows={[
          {
            id: symbol,
            name: "Microsoft",
            group: "Equities",
            unit: "USD",
            last: "1",
            previous: "1",
            window: "1",
            date: ref.period,
          },
        ]}
        rowExplore={
          <ExploreEntry
            label="Explore selected row"
            frame={{
              title: "Explore MSFT",
              selection: view,
              cutoff: ref.period,
              research: research ?? {
                signal: new AbortController().signal,
                authorize: async () => true,
              },
            }}
            source={{
              widget: "qopenbb_market_monitor",
              role: "equities",
              instrument: symbol,
              comparison: null,
              start: ref.period,
              end: ref.period,
              cutoff: ref.period,
            }}
            capture={{ selection, focus: { kind: "row", key: symbol } }}
            captureReturn={() => restore}
          />
        }
      />
    </SlotContext.Provider>
  );
}
function install() {
  shell.isShared = false;
  useAuthStore.setState({ user: { uuid: "owner", token: "session" } as never });
  useBackendConnectorStore.setState({ apiSources: [source] });
  useAppStore.setState({
    items: { desk: { data: { widgets: [shell.widget] } } } as never,
  });
}
it("previews Income from the mounted source and confirms only an explicit fiscal count, without dashboard writes", async () => {
  const user = userEvent.setup();
  const restore = vi.fn();
  const renderDestination = vi.fn((_props: JourneyDestinationProps) => (
    <p>Temporary Income</p>
  ));
  const updateWidget = vi.fn();
  install();
  useAppStore.setState({
    items: { desk: { data: { widgets: [shell.widget] } } } as never,
    updateWidget,
  });
  const initial = JSON.stringify(useAppStore.getState().items);
  render(
    <main id="workarea">
      <section aria-label="Dashboard">
        <JourneyHost renderDestination={renderDestination}>
          <MountedMonitor restore={restore} />
        </JourneyHost>
      </section>
    </main>,
  );
  const area = screen.getByRole("main");
  const dashboard = screen.getByRole("region", {name: "Dashboard"});
  const trigger = screen.getByRole("button", { name: "Explore selected row" });
  area.scrollTop = 320;
  await user.click(trigger);
  const add = await screen.findByRole("button", { name: "Add data" });
  expect(screen.getByRole("dialog").parentElement).toBe(area);
  expect(area.scrollTop).toBe(0);
  expect(dashboard.inert).toBe(true);
  expect(screen.queryByRole("searchbox")).toBeNull();
  await user.click(add);
  const search = await screen.findByRole("searchbox", { name: "Search destinations" });
  await waitFor(() => expect(search).toHaveFocus());
  const bubbled = vi.fn();
  document.addEventListener("keydown", bubbled);
  try {
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }])
      fireEvent.keyDown(search, { key: "m", keyCode: 77, ...modifiers });
    expect(bubbled).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(search, { key: "m", keyCode: 77 });
    fireEvent.keyDown(search, { key: "k", keyCode: 75, ctrlKey: true });
    fireEvent.keyDown(search, { key: "M", keyCode: 77, ctrlKey: true, shiftKey: true });
    expect(bubbled).toHaveBeenCalledTimes(2);
  } finally {
    document.removeEventListener("keydown", bubbled);
  }
  await user.type(search, "income{Enter}");
  expect(await screen.findByText("Request different data")).toBeVisible();
  expect(screen.getByRole("button", { name: "Confirm and open" })).toBeDisabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("button", { name: "Add data" })).toHaveFocus());
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  expect(dashboard.inert).toBe(false);
  expect(area.scrollTop).toBe(320);
  expect(renderDestination).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(await screen.findByRole("button", { name: "Add data" }));
  await user.type(await screen.findByRole("searchbox"), "income{Enter}");
  await user.type(screen.getByRole("spinbutton", { name: "Limit" }), "5");
  await user.click(screen.getByRole("button", { name: "Confirm and open" }));
  expect(await screen.findByText("Temporary Income")).toBeVisible();
  expect(renderDestination.mock.calls.at(-1)?.[0]).toMatchObject({
    plan: {
      destination: income,
      accepted: true,
      inputs: { limit: 5, period: "annual" },
    },
    tree: { activeId: expect.any(String) },
  });
  expect(updateWidget).not.toHaveBeenCalled();
  expect(JSON.stringify(useAppStore.getState().items)).toBe(initial);
  await user.click(screen.getByRole("button", { name: "Return to source" }));
  expect(restore).toHaveBeenCalledTimes(2);
});

it("hides unlisted shared destinations, explains denied and incompatible choices, and closes on origin revocation", async () => {
  install();
  const user = userEvent.setup();
  useBackendConnectorStore.setState({
    apiSources: [{ ...source, isSharedSource: true }],
  });
  const backend = {
    uuid: source.id,
    name: source.name,
    url: source.url,
    endpointHeaders: [],
    templates: [],
    access: "access",
    widgets: [
      { widgetId: shell.widget.widgetId, access: "access" },
      { widgetId: income, access: "no-access" },
      { widgetId: fred, access: "access" },
    ],
  };
  usePermissionsStore.setState({
    permissions: { backends: [backend], files: [], prompts: [] },
  });
  render(<MountedMonitor restore={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Explore selected row" }));
  await user.click(await screen.findByRole("button", { name: "Add data" }));
  await screen.findByRole("searchbox");
  expect(screen.queryByRole("button", { name: widgets[ratios].name })).toBeNull();
  expect(screen.getByRole("button", { name: widgets[income].name })).toBeDisabled();
  expect(screen.getByRole("button", { name: widgets[fred].name })).toBeDisabled();
  expect(screen.getByText("Access to this destination is unavailable.")).toBeVisible();
  expect(
    screen.getByText("This destination requires a verified compatible subject."),
  ).toBeVisible();
  act(() =>
    usePermissionsStore.setState({
      permissions: { backends: [], files: [], prompts: [] },
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("checks the live opening at admission and keeps a separately authorized branch across origin edition changes", async () => {
  install();
  const original = new AbortController();
  const child = new AbortController();
  const access = {
    signal: original.signal,
    authorize: async () => true,
    independent: () => ({ signal: child.signal, authorize: async () => true }),
  };
  const user = userEvent.setup();
  const renderDestination = vi.fn(({ entry }: JourneyDestinationProps) => (
    <p>
      {entry.frame.research.signal === child.signal
        ? "Admitted frozen branch"
        : "Unbound branch"}
    </p>
  ));
  const display = (selection: Selection) => (
    <JourneyHost renderDestination={renderDestination}>
      <MountedMonitor restore={() => {}} research={access} selection={selection} />
    </JourneyHost>
  );
  const host = render(display(watchlist));
  await user.click(screen.getByRole("button", { name: "Explore selected row" }));
  await user.click(await screen.findByRole("button", { name: "Add data" }));
  await user.type(await screen.findByRole("searchbox"), "income{Enter}");
  await user.type(screen.getByRole("spinbutton", { name: "Limit" }), "5");
  host.rerender(
    display({ ...watchlist, stamp: { ...watchlist.stamp, revision: "replacement" } }),
  );
  await user.click(screen.getByRole("button", { name: "Confirm and open" }));
  expect(await screen.findByText(/The plan changed/)).toBeVisible();
  expect(renderDestination).not.toHaveBeenCalled();
  host.rerender(display(watchlist));
  await user.click(screen.getByRole("button", { name: "Confirm and open" }));
  expect(await screen.findByText("Admitted frozen branch")).toBeVisible();
  act(() => original.abort());
  expect(screen.getByText("Admitted frozen branch")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByText(/The source selection changed/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add data" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Forward" }));
  expect(await screen.findByText("Admitted frozen branch")).toBeVisible();
  act(() => child.abort());
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("parks a branch, returns through its breadcrumb and follows the preferred child", async () => {
  install();
  const user = userEvent.setup();
  const restore = vi.fn();
  render(
    <JourneyHost renderDestination={() => <p>Income view</p>}>
      <MountedMonitor restore={restore} />
    </JourneyHost>,
  );
  await user.click(screen.getByRole("button", { name: "Explore selected row" }));
  await user.click(await screen.findByRole("button", { name: "Add data" }));
  await user.type(await screen.findByRole("searchbox"), "income{Enter}");
  await user.type(screen.getByRole("spinbutton", { name: "Limit" }), "5");
  await user.click(screen.getByRole("button", { name: "Confirm and open" }));
  await screen.findByText("Income view");
  await user.click(screen.getByRole("button", { name: "Minimize" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(restore).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Reopen investigation" }));
  await user.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Add data" })).toHaveFocus());
  await user.click(screen.getByRole("button", { name: "Forward" }));
  expect(await screen.findByText("Income view")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Return to source" }));
  expect(restore).toHaveBeenCalledTimes(1);
});
