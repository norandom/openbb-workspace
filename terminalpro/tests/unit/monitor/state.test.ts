import { expect, it, vi } from "vitest";
import { type MonitorCopy, monitorSession } from "../../../src/lib/monitor/state";

const window = {
  start: "2025-01-01",
  end: "2025-06-30",
  cutoff: "2025-06-30T14:00:00Z",
  zone: "UTC",
};
const desktop = { left_percent: 62, upper_percent: 62 };

function setup() {
  const tabs = ["equities", "commodities", "macro"].map((role, i) => ({
    id: `copy:t${i}`,
    widgets: [
      {
        id: `copy:w${i}`,
        widgetId: "qopenbb_market_monitor",
        type: "qopenbb_market_monitor",
        storage: {
          unrelated: 1,
          monitor: {
            role,
            ...(role === "macro"
              ? { schema_version: "monitor-v1", version: 5, window }
              : {}),
            view: {
              members: ["A", "B"],
              active: ["A"],
              selected: "A",
              comparison: "B",
              currency_mode: "same_currency",
              horizon: "previous",
              filters: [],
              scale: "native",
              context: "monitor",
              scroll_anchor: null,
              last_focus: null,
              desktop,
            },
          } as Record<string, unknown>,
        },
      },
    ],
  }));
  type Widget = (typeof tabs)[number]["widgets"][number];
  const copy: MonitorCopy<Widget> = {
    id: "copy",
    template: "market-monitor",
    access: "edit",
    tabs,
  };
  const updateWidget = vi.fn((id: string, widget: Widget) => {
    tabs.find((tab) => tab.id === id)!.widgets[0] = structuredClone(widget);
  });
  const open = () => monitorSession({ read: () => copy, updateWidget });
  return { copy, tabs, open, session: open(), updateWidget };
}

it("restores by actual id, then saved role, then Macro, preserving independent views", () => {
  const { session, open, updateWidget } = setup();
  expect(session.restore("copy")).toMatchObject({ active_role: "macro" });
  expect(session.restore("copy", "copy:t0")).toMatchObject({ active_role: "equities" });
  const view = {
    members: ["C", "B"],
    selected: "C",
    active: ["C"],
    comparison: "B",
    filters: ["sector"],
    currency_mode: "local_returns",
    scale: "million",
    context: "comparison",
    horizon: "window",
    last_focus: "C",
    scroll_anchor: "C",
  } as const;
  const changed = { ...window, end: "2025-06-29" };
  const saved = session.commit(
    "copy:t0",
    {
      window: changed,
      view: { ...view, members: ["C", "B"], active: ["C"], filters: ["sector"] },
    },
    5,
  );
  expect(
    updateWidget.mock.calls.map(([id, w]) => [id, w.id, w.storage.unrelated]),
  ).toEqual([
    ["copy:t0", "copy:w0", 1],
    ["copy:t2", "copy:w2", 1],
  ]);
  expect(open().restore("copy")).toEqual(saved);
  expect(saved).toMatchObject({
    active_role: "equities",
    version: 6,
    window: changed,
    views: [
      { role: "macro", view: { selected: "A" } },
      { role: "equities", view },
      { role: "commodities", view: { selected: "A" } },
    ],
  });
  expect(open().restore("copy", "copy:t1")).toMatchObject({
    active_role: "commodities",
  });
});

it("persists only explicit desktop edits and keeps narrow saves local", () => {
  const { session, open } = setup();
  session.restore("copy");
  const layout = { left_percent: 55, upper_percent: 68 };
  session.commit("copy:t1", { desktopEdit: layout }, 5);
  session.commit("copy:t1", { view: { selected: "B" } }, 6);
  expect(open().restore("copy")).toMatchObject({
    views: [
      { view: { desktop } },
      { view: { desktop } },
      { view: { desktop: layout, selected: "B" } },
    ],
  });
});

it("keeps reader changes ephemeral, rechecking access before each write", () => {
  const { copy, session, open, updateWidget } = setup();
  copy.access = "view";
  session.restore("copy");
  session.commit("copy:t0", { view: { selected: "B" } }, 5);
  expect(session.restore("copy", "copy:t1")).toMatchObject({
    version: 6,
    active_role: "commodities",
  });
  expect(session.commit("copy:t1", {}, 6)).toMatchObject({
    version: 7,
    views: [{}, { view: { selected: "B" } }, {}],
  });
  expect(open().restore("copy")).toMatchObject({ version: 5 });
  copy.access = "denied";
  expect(session.commit("copy:t1", {}, 7)).toMatchObject({ error: "invalid_copy" });
  expect(session.restore("copy", "copy:t0")).toMatchObject({ error: "invalid_copy" });
  expect(updateWidget).not.toHaveBeenCalled();
});

it("reloads a competing edit for reconciliation without overwriting it", () => {
  const { session, open, updateWidget } = setup();
  session.restore("copy");
  const other = open();
  other.restore("copy");
  const current = other.commit("copy:t2", { view: { selected: "B" } }, 5);
  expect(session.commit("copy:t0", {}, 5)).toMatchObject({
    error: "conflict",
    current,
  });
  expect(updateWidget).toHaveBeenCalledTimes(1);
});

it("migrates a missing mode conservatively in memory and preserves an explicit choice", () => {
  const { tabs, session, updateWidget, open } = setup();
  const view = tabs[0].widgets[0].storage.monitor.view as Record<string, unknown>;
  delete view.currency_mode;
  expect(session.restore("copy")).toMatchObject({
    views: [{}, { view: { currency_mode: "same_currency" } }, {}],
  });
  expect(view).not.toHaveProperty("currency_mode");
  expect(updateWidget).not.toHaveBeenCalled();
  session.commit("copy:t0", { view: { currency_mode: "local_returns" } }, 5);
  expect(open().restore("copy")).toMatchObject({
    views: [{}, { view: { currency_mode: "local_returns" } }, {}],
  });
});

it("leaves unrecognized personal state intact and refuses stale links and invalid changes", () => {
  const { session, tabs, updateWidget } = setup();
  expect(session.restore("other")).toMatchObject({ error: "invalid_copy" });
  expect(session.restore("copy", "old:t0")).toMatchObject({ error: "invalid_copy" });
  session.restore("copy");
  expect(session.commit("copy:t0", { view: { selected: "missing" } }, 5)).toMatchObject(
    { error: "invalid_change" },
  );
  tabs[2].widgets[0].storage.monitor.schema_version = "monitor-v9";
  expect(session.commit("copy:t0", {}, 5)).toMatchObject({ error: "invalid_copy" });
  expect(session.restore("copy")).toMatchObject({
    error: "invalid_copy",
    message: expect.stringMatching(/version/i),
  });
  expect(updateWidget).not.toHaveBeenCalled();
});

it("rejects ambiguous roles and widget instances", () => {
  const { session, tabs } = setup();
  tabs[0].widgets[0].storage.monitor.role = "commodities";
  expect(session.restore("copy")).toMatchObject({ error: "invalid_copy" });
  tabs[0].widgets[0].storage.monitor.role = "equities";
  tabs[0].widgets.push(tabs[0].widgets[0]);
  expect(session.restore("copy")).toMatchObject({ error: "invalid_copy" });
});

it("validates the entire change before touching either widget", () => {
  const { session, updateWidget } = setup();
  session.restore("copy");
  for (const change of [
    { window: { ...window, end: "2024-01-01" } },
    { window: { ...window, zone: "Unknown/Zone" } },
    { window: { ...window, cutoff: "2025-01-01T10:30:00" } },
    { view: { active: ["A", "A"] } },
    { view: { members: ["B"] } },
    { view: { selected: "B", desktop: { upper_percent: 5, left_percent: 5 } } },
    { view: { selected: "B", observations: ["private"] } },
  ]) {
    expect(session.commit("copy:t0", change, 5)).toMatchObject({
      error: "invalid_change",
    });
  }
  expect(session.commit("old:t0", {}, 5)).toMatchObject({ error: "invalid_change" });
  expect(session.commit("copy:t1", {}, 4)).toMatchObject({ error: "conflict" });
  expect(updateWidget).not.toHaveBeenCalled();
});

it("checks template, renderer, and unique per-copy IDs", () => {
  const { session, tabs, copy } = setup();
  copy.template = "other";
  expect(session.restore("copy")).toMatchObject({ error: "invalid_copy" });
  copy.template = "market-monitor";
  tabs[1].widgets[0].type = "table";
  expect(session.restore("copy")).toMatchObject({ error: "invalid_copy" });
  tabs[1].widgets[0].type = "qopenbb_market_monitor";
  tabs[1].widgets[0].id = "copy:w0";
  expect(session.restore("copy")).toMatchObject({ error: "invalid_copy" });
});
