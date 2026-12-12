import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { GridLayout } from "~/components/GridLayout";
import { Surface } from "~/components/Widgets/Monitor/Surface";
import { app } from "./app";

const shell = vi.hoisted(() => ({
  tab: "01-macro",
  data: {} as Record<string, unknown>,
  save: vi.fn(),
}));
vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({
    currentTab: shell.tab,
    tabId: "copy",
    layouts: [],
  }),
}));
vi.mock("~/lib/state/app", () => ({
  useShallowAppStore: (select: Function) =>
    select({
      items: { copy: { data: shell.data } },
      updateTabWidgetsLayout: shell.save,
    }),
}));
vi.mock("~/lib/state/theme", () => ({ useShallowThemeStore: () => ({}) }));
vi.mock("~/hooks/useIsMobile", () => ({ default: () => false }));
vi.mock("~/lib/utils", () => ({ cn: () => "" }));
vi.mock("~/components/GridLayout.hooks", () => ({
  useDragAndDropFiles: () => ({ getRootProps: () => ({}), getInputProps: () => ({}) }),
}));
vi.mock("~/components/AI/DragFileHere", () => ({ default: () => null }));
vi.mock("~/components/Icon", () => ({ default: () => null }));
vi.mock("@jose-donato/react-grid-layout", async () => {
  const { forwardRef } = await import("react");
  return {
    Responsive: vi.fn(),
    WidthProvider: () =>
      forwardRef<HTMLParagraphElement>((_props, ref) => <p ref={ref}>Ordinary grid</p>),
  };
});

function provision() {
  const tabs = Object.values(app.tabs);
  const widgets = tabs.map(({ id, layout: [item] }) => ({
    id: `instance-${id}`,
    widgetId: item.i,
    type: item.i,
    sourceId: "src",
    innerTab: id,
    storage: structuredClone(item.state.storage),
  }));
  Object.assign(widgets[0].storage.monitor, {
    window: {
      start: "2026-01-01",
      end: "2026-03-31",
      cutoff: "2026-03-31T02:11:00Z",
      zone: "UTC",
    },
  });
  const nav = {
    id: "nav",
    widgetId: "navigation_bar",
    storage: { tabs: tabs.map(({ id, name }) => ({ id, name })) },
  };
  return {
    templateId: "custom-src-market-monitor",
    template: app.template,
    widgets: [...widgets, nav] as [...typeof widgets, typeof nav],
    gridLayout: Object.fromEntries(
      widgets.map((w) => [w.innerTab, [{ i: nav.id }, { i: w.id }]]),
    ),
  };
}
function grid() {
  return (
    <GridLayout saveTab key={shell.tab}>
      <div data-widget-id="nav">
        <button>Tabs</button>
      </div>
      <div data-widget-id={`instance-${shell.tab}`}>
        <Surface instanceId={`instance-${shell.tab}`} />
      </div>
    </GridLayout>
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
});
it("mounts only the active view at positive live bounds, releases observers and never saves the projection", () => {
  shell.data = provision();
  shell.tab = "01-macro";
  let resize: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        resize = cb;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  let width = 0;
  const rect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => new DOMRect(0, 0, width, 748));
  const { rerender, unmount } = render(grid());
  expect(screen.getAllByRole("button")).toHaveLength(1);
  width = 1440;
  act(() => resize());
  expect(screen.getByRole("region", { name: "macro" })).toBeVisible();
  width = 0;
  act(() => resize());
  expect(screen.getByRole("region", { name: "macro" })).toBeVisible();
  width = 400;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(
    screen.getByRole("region", { name: "macro" }).closest("[data-widget-id]"),
  ).toHaveStyle({
    width: "400px",
    height: "748px",
  });
  shell.tab = "02-equities";
  delete shell.data.template;
  rerender(grid());
  expect(screen.queryByRole("region", { name: "macro" })).toBeNull();
  expect(screen.getByRole("region", { name: "equities" })).toBeVisible();
  expect(screen.getAllByText("Tabs")).toHaveLength(1);
  unmount();
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(shell.save).not.toHaveBeenCalled();
  rect.mockRestore();
});
it("repairs duplicate, foreign, missing or misidentified instances without creating a fallback cell", () => {
  shell.tab = "01-macro";
  for (const breakCopy of [
    (copy) => copy.gridLayout["01-macro"].push({ i: "nav" }),
    (copy) => Object.assign(copy.widgets[1], { innerTab: "01-macro" }),
    (copy) => (copy.templateId = "custom-other-market-monitor"),
    (copy) => (copy.template = "other"),
    (copy) => copy.widgets.pop(),
    (copy) => Object.assign(copy.widgets[0].storage, { monitor: { role: "equities" } }),
    (copy) => (copy.widgets[0].widgetId = "alias"),
    (copy) => Object.assign(copy.widgets[1], { type: "table" }),
    (copy) => (copy.gridLayout["01-macro"][1].i = "instance-02-equities"),
  ] as ((copy: ReturnType<typeof provision>) => void)[]) {
    const copy = provision();
    breakCopy(copy);
    shell.data = copy;
    const { unmount } = render(grid());
    expect(screen.getByRole("alert")).toHaveTextContent(/reopen/i);
    expect(screen.queryByText("Ordinary grid")).toBeNull();
    unmount();
  }
});

it("keeps an unrelated Bond Market Monitor app in its ordinary grid", () => {
  shell.tab = "bonds";
  shell.data = {
    templateId: "custom-source-bond-market-monitor",
    name: "Bond Market Monitor",
    widgets: [{ id: "yields", type: "table", widgetId: "bond_yields" }],
    gridLayout: { bonds: [{ i: "yields" }] },
  };
  render(
    <GridLayout saveTab>
      <div data-widget-id="yields" />
    </GridLayout>,
  );
  expect(screen.getByText("Ordinary grid")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("navigates only native tabs and restores the last row after a keyed route remount", async () => {
  shell.data = provision();
  const rect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => new DOMRect(0, 0, 1440, 748));
  const user = userEvent.setup();
  const activate = vi.fn((id: string) => {
    shell.tab = id;
  });
  function route() {
    return (
      <GridLayout saveTab key={shell.tab}>
        <div data-widget-id="nav">
          <div className="group/widget">
            {Object.values(app.tabs).map(({ id }) => (
              <button type="button" key={id} onClick={() => activate(id)}>
                {id}
              </button>
            ))}
            <div>
              <button type="button">Edit</button>
            </div>
          </div>
        </div>
        <div data-widget-id={`instance-${shell.tab}`}>
          <Surface instanceId={`instance-${shell.tab}`} onSelect={vi.fn()} />
        </div>
      </GridLayout>
    );
  }
  shell.tab = "01-macro";
  const { rerender } = render(route());
  const button = (name: string) => screen.getByRole("button", { name });
  button("T10YIE").focus();
  button("01-macro").focus();
  await user.keyboard("{ArrowLeft}");
  expect(button("03-commodities")).toHaveFocus();
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(button("02-equities")).toHaveFocus();
  expect(activate).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(activate).toHaveBeenCalledOnce();
  rerender(route());
  await user.click(button("01-macro"));
  rerender(route());
  expect(button("T10YIE")).toHaveFocus();
  rect.mockRestore();
});
