import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { project } from "~/components/Widgets/Monitor/display";
import { Host } from "~/components/Widgets/Monitor/Host";
import { SlotContext } from "~/components/Widgets/Monitor/Surface";
import { contextFromSaved } from "~/lib/monitor/contract";
import { monitorRoute, workspaceSession } from "~/lib/monitor/workspace";
import type { TabData, Widget } from "~/lib/state/app";
import { example } from "./example";
import { provision } from "./navigationFixture";

function shell(shared = false) {
  const copy = provision() as unknown as TabData;
  const update = vi.fn((id: string, widget: Widget) => {
    expect(id).toBe("outer");
    copy.widgets = copy.widgets.map((w) => (w.id === widget.id ? widget : w));
  });
  const read = vi.fn((id: string) => (id === "outer" ? copy : undefined));
  const connect = () => workspaceSession("outer", shared, read, update);
  return { copy, read, update, connect };
}

it("resolves links only inside the authorized dashboard and keeps the actual Macro owner", () => {
  const { copy, connect, update, read } = shell();
  const initial = monitorRoute(copy, new URLSearchParams());
  expect(initial?.active.role).toBe("macro");
  const linked = monitorRoute(copy, new URLSearchParams("tab=02-equities"));
  expect(linked?.active.role).toBe("equities");
  for (const bad of [
    "tab=unknown",
    "tab=",
    "tab=02-equities&tab=01-macro",
    "tab=constructor",
  ])
    expect(monitorRoute(copy, new URLSearchParams(bad))).toBeNull();
  const session = connect();
  const state = session.restore("outer", "02-equities");
  expect(session.restore("unknown")).toHaveProperty("error");
  expect(session.restore("outer", "02-equities")).toEqual(state);
  const view = linked.active.view;
  const selected = view.members[1];
  const change = {
    window: { ...linked.state.window, start: "2025-01-01" },
    view: {
      active: [selected],
      filters: [selected],
      selected,
      scroll_anchor: selected,
      last_focus: selected,
      comparison: view.members[0],
    },
    desktopEdit: { left_percent: 52, upper_percent: 66 },
  };
  expect(session.commit("02-equities", change, 0)).toHaveProperty("version", 1);
  expect(update.mock.calls.map(([id, w]) => [id, w.id])).toEqual([
    ["outer", "instance-02-equities"],
    ["outer", "instance-01-macro"],
  ]);
  const reopened = monitorRoute(copy, new URLSearchParams());
  expect(reopened.active.view).toMatchObject({
    ...change.view,
    desktop: change.desktopEdit,
  });
  expect(reopened.active.role).toBe("equities");
  const other = monitorRoute(copy, new URLSearchParams("tab=03-commodities"));
  expect(other.state.window).toEqual(change.window);
  expect(other.active.view.filters).toEqual([]);
  read.mockReturnValue(undefined);
  expect(session.commit("02-equities", {}, 1)).toHaveProperty("error");
  expect(update).toHaveBeenCalledTimes(2);
});

it("retains a shared reader's private window through tab remounts without updating the owner", () => {
  const { connect, update, copy } = shell(true);
  const session = connect();
  const initial = monitorRoute(copy, new URLSearchParams());
  session.restore("outer", "03-commodities");
  const window = { ...initial.state.window, start: "2025-01-01" };
  expect(session.commit("03-commodities", { window }, 0)).toHaveProperty("version", 1);
  expect(connect().restore("outer", "01-macro")).toMatchObject({ window });
  expect(update).not.toHaveBeenCalled();
  expect(monitorRoute(copy, new URLSearchParams()).state.window).toEqual(
    initial.state.window,
  );
});

const stores = vi.hoisted(() => ({ local: null, shared: null, tab: "" }));
vi.mock("~/lib/state/app", () => ({ useAppStore: { getState: () => stores.local } }));
vi.mock("~/lib/state/sharedApp", () => ({
  useSharedAppStore: { getState: () => stores.shared },
}));
vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({ tabId: "outer", currentTab: stores.tab, isShared: false }),
}));
vi.mock("~/components/Widgets/Monitor/IssuerBoundary", () => ({
  IssuerBoundary: ({ children }) => children,
  useOpenIssuer: () => undefined,
}));
it("dispatches only current evidence, restores row focus and switches without stale data", () => {
  const { copy, update } = shell();
  stores.local = {
    items: { outer: { data: copy } },
    updateWidget: update,
    updateTabData: vi.fn(),
  };
  stores.shared = { sharedItems: {} };
  const initial = monitorRoute(copy, new URLSearchParams());
  const request = { ...contextFromSaved(initial.state, "macro"), generation: 1 };
  const snapshot = example();
  const evidence = {
    request,
    snapshot,
    projection: project(snapshot, "native", request),
    inspect: vi.fn(),
  };
  function visit(tab: string, live = evidence) {
    stores.tab = tab;
    const slot = monitorRoute(copy, new URLSearchParams({ tab }));
    return (
      <SlotContext.Provider key={tab} value={slot}>
        <Host instanceId={slot.active.widget_id} evidence={live} />
      </SlotContext.Provider>
    );
  }
  const page = render(visit("01-macro"));
  expect(screen.getByText("01 Rates and financial conditions")).toBeTruthy();
  const row = page.container.querySelectorAll<HTMLButtonElement>("[data-row]")[1];
  fireEvent.focusIn(row);
  fireEvent.click(row);
  expect(monitorRoute(copy, new URLSearchParams()).active.view.selected).toEqual(
    row.dataset.row,
  );
  expect(screen.queryByText("01 Rates and financial conditions")).toBeNull();
  page.rerender(visit("02-equities"));
  expect(monitorRoute(copy, new URLSearchParams()).active.role).toBe("equities");
  expect(screen.queryByText("01 Rates and financial conditions")).toBeNull();
  for (const [role, tab, title] of [
    ["equities", "02-equities", "Equities"],
    ["commodities", "03-commodities", "Commodities"],
  ] as const) {
    const next = { ...contextFromSaved(initial.state, role), generation: 1 };
    page.rerender(visit(tab, { ...evidence, request: next }));
    expect(screen.getByText(`01 ${title}`)).toBeTruthy();
  }
  page.rerender(visit("01-macro"));
  expect(document.activeElement.getAttribute("data-row")).toBe(row.dataset.row);
});
it("remembers a scrolled row independently of keyboard focus and projects desktop preferences", () => {
  const { copy, update } = shell();
  stores.local = {
    items: { outer: { data: copy } },
    updateWidget: update,
    updateTabData: vi.fn(),
  };
  stores.tab = "01-macro";
  const initial = monitorRoute(copy, new URLSearchParams());
  initial.active.view.desktop.left_percent = 51;
  const session = workspaceSession("outer", false, () => copy, update);
  session.restore("outer");
  session.commit(stores.tab, { desktopEdit: initial.active.view.desktop }, 0);
  const slot = monitorRoute(copy, new URLSearchParams());
  const page = render(
    <SlotContext.Provider value={slot}>
      <Host instanceId={slot.active.widget_id} />
    </SlotContext.Provider>,
  );
  const rows = page.container.querySelectorAll<HTMLButtonElement>("[data-row]");
  fireEvent.focusIn(rows[3]);
  const table = screen.getByRole("region", { name: "Scroll watchlist" });
  rows.forEach((row, i) =>
    vi
      .spyOn(row, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, (i - 1) * 31, 40, 31)),
  );
  fireEvent.scroll(table);
  const saved = monitorRoute(copy, new URLSearchParams()).active.view;
  expect(saved.scroll_anchor).toEqual(rows[1].dataset.row);
  expect(saved.last_focus).toEqual(rows[3].dataset.row);
  expect(
    page.container
      .querySelector<HTMLElement>(".monitor-surface")
      .style.getPropertyValue("--monitor-left"),
  ).toBe("51fr");
});

it("keeps a filtered comparison out of pending and loaded watchlists", () => {
  const { copy, connect, update } = shell();
  stores.local = {
    items: { outer: { data: copy } },
    updateWidget: update,
    updateTabData: vi.fn(),
  };
  stores.shared = { sharedItems: {} };
  stores.tab = "01-macro";
  const session = connect();
  session.restore("outer");
  const [selected, comparison] = monitorRoute(copy, new URLSearchParams()).active.view
    .members;
  session.commit(
    stores.tab,
    { view: { active: [selected], filters: [selected], comparison } },
    0,
  );
  const slot = monitorRoute(copy, new URLSearchParams());
  const request = { ...contextFromSaved(slot.state, "macro"), generation: 1 };
  expect(request.members).toEqual([selected, comparison]);
  const snapshot = example();
  const evidence = {
    request,
    snapshot,
    projection: project(snapshot, "native", request),
    inspect: vi.fn(),
  };
  const body = (loaded: boolean) => (
    <SlotContext.Provider value={slot}>
      <Host
        instanceId={slot.active.widget_id}
        evidence={loaded ? evidence : undefined}
      />
    </SlotContext.Provider>
  );
  const page = render(body(false));
  const visible = () =>
    Array.from(
      page.container.querySelectorAll<HTMLButtonElement>("[data-row]"),
      (el) => el.dataset.row,
    );
  expect(visible()).toEqual([selected]);
  page.rerender(body(true));
  expect(visible()).toEqual([selected]);
});
