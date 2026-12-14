import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createRef, type RefObject } from "react";
import type { ImperativePanelGroupHandle } from "react-resizable-panels";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResizablePanelGroup, ResizablePanel } from "~/components/ui/Resizable";
import {
  LeftSidePanel,
  MobileLeftSidePanel,
} from "~/components/LayoutAuth/AppLayout/LeftSidePanel";
import BottomTabBar from "~/components/LayoutAuth/Mobile/BottomTabBar";
import { MobileProvider } from "~/lib/providers/MobileProvider";
import { useAppStore } from "~/lib/state/app";
import { useSidebarStore } from "~/lib/state/sidebar";

// The SSR entry skips panel registration. Exercise the same package build as the browser.
vi.mock("react-resizable-panels", () =>
  vi.importActual(
    "../../../../node_modules/react-resizable-panels/dist/react-resizable-panels.browser.development.js",
  ),
);

let mobileScreen = false;
vi.mock("~/hooks/useIsMobile", () => ({ default: () => mobileScreen }));
vi.mock("~/components/General/Feedback", () => ({ default: () => null }));
vi.mock("~/components/General/ChangelogDialog", () => ({ default: () => null }));
vi.mock("~/components/LayoutAuth/McpCompanionModal", () => ({
  McpCompanionModal: () => null,
}));
vi.mock("~/components/LayoutAuth/HamburgerMenu", () => ({ default: () => null }));
vi.mock("~/components/LayoutAuth/DropdownSubs/DashboardPopup", () => ({
  default: () => null,
}));
vi.mock("~/components/LayoutAuth/DropdownSubs/FolderPopup", () => ({
  default: () => null,
}));
vi.mock("~/components/AI/hooks/useCopilotAvailable", () => ({
  useCopilotAvailable: () => false,
}));
vi.mock("~/components/AI/hooks/useStreaming", () => ({
  useStreamingStore: { getState: () => ({ dispatch: vi.fn() }) },
}));

function CurrentRoute() {
  const { pathname, search } = useLocation();
  return (
    <output>
      {pathname}
      {search}
    </output>
  );
}

function mount(mobile = false, group?: RefObject<ImperativePanelGroupHandle>) {
  mobileScreen = mobile;
  return render(
    <MemoryRouter initialEntries={["/app/monitor?tab=overview"]}>
      <MobileProvider>
        <Routes>
          <Route
            path="/app/:id"
            element={
              <>
                {mobile ? (
                  <>
                    <MobileLeftSidePanel />
                    <BottomTabBar />
                  </>
                ) : (
                  <ResizablePanelGroup
                    ref={group}
                    direction="horizontal"
                    id="workspace"
                  >
                    <LeftSidePanel />
                    <ResizablePanel id="center-panel" defaultSize={82} />
                  </ResizablePanelGroup>
                )}
                <CurrentRoute />
              </>
            }
          />
        </Routes>
      </MobileProvider>
    </MemoryRouter>,
  );
}

describe("workspace navigation", () => {
  beforeEach(() => {
    const root = {
      index: "root",
      isRoot: true,
      isFolder: true,
      children: ["desk"],
      data: { name: "Root" },
    };
    const desk = {
      index: "desk",
      parentId: "root",
      isFolder: true,
      children: ["monitor", "annual"],
      data: { name: "Research desk" },
    };
    const monitor = {
      index: "monitor",
      parentId: "desk",
      data: { name: "Market Monitor", currentTab: "overview" },
    };
    const annual = {
      index: "annual",
      parentId: "desk",
      data: { name: "Annual Review", currentTab: "income" },
    };
    const items = { root, desk, monitor, annual };
    useAppStore.setState({
      rootItem: root,
      items,
      sideBarItems: items,
      hasItems: true,
    });
    useSidebarStore.setState({
      activeItem: "monitor",
      focusedItem: "monitor",
      expandedItems: ["root", "desk"],
      expandedMyDashboards: true,
      expandedLibrary: true,
      effectiveExpanded: true,
      width: 18,
      scrollY: 28,
    });
    HTMLElement.prototype.scrollTo ??= vi.fn();
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
  });

  it("announces the current dashboard and keeps the tree state through disclosure and compact mode", async () => {
    const user = userEvent.setup();
    mount();
    const dashboard = () =>
      screen.getByRole("treeitem", { name: "Market Monitor", current: "page" });
    expect(dashboard()).toBeVisible();
    expect(
      screen.getByRole("treeitem", { name: "Research desk", expanded: true }),
    ).toBeVisible();
    const section = screen.getByRole("button", {
      name: "My Dashboards",
      expanded: true,
    });
    section.focus();
    await user.keyboard("{Enter}");
    expect(section).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("link", { name: "Market Monitor", current: "page" }),
    ).toBeVisible();
    await user.keyboard(" ");
    expect(dashboard()).toBeVisible();
    act(() => useSidebarStore.getState().setEffectiveExpanded(false));
    const apps = screen.getByRole("link", { name: "Apps" });
    act(() => apps.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Apps");
    act(() => useSidebarStore.getState().setEffectiveExpanded(true));
    expect(dashboard()).toBeVisible();
    expect(useSidebarStore.getState()).toMatchObject({
      width: 18,
      scrollY: 28,
      expandedItems: ["root", "desk"],
    });
    await user.click(screen.getByRole("treeitem", { name: "Annual Review" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("/app/annual?tab=income"),
    );
    expect(
      screen.getByRole("treeitem", { name: "Annual Review", current: "page" }),
    ).toBeVisible();
  });

  it("restores the resized panel, tree position, expanded folder and route after collapsing", async () => {
    const user = userEvent.setup();
    const group = createRef<ImperativePanelGroupHandle>();
    const { container } = mount(false, group);
    const panel = container.querySelector<HTMLElement>('[data-panel-id="left-panel"]')!;
    const scroller = panel.querySelector<HTMLElement>(
      '[data-section="my-dashboards"] [data-content]',
    )!;
    // jsdom provides the real panel state machine, but needs a viewport for scroll events.
    Object.defineProperties(scroller, {
      clientHeight: { value: 32 },
      clientWidth: { get: () => Number(panel.style.flexGrow) * 10 },
    });
    Object.defineProperty(scroller, "scrollTo", {
      value: ({ top }: ScrollToOptions) => {
        scroller.scrollTop = top ?? 0;
      },
    });
    act(() => group.current!.setLayout([16, 84]));
    const width = Number(panel.style.flexGrow);
    expect(width).toBe(16);
    scroller.scrollTop = 42;
    fireEvent.scroll(scroller);

    await user.click(screen.getByText("Toggle Left Sidebar"));
    expect(Number(panel.style.flexGrow)).toBe(0);
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    expect(useSidebarStore.getState()).toMatchObject({ width, scrollY: 42 });
    await user.click(screen.getByText("Toggle Left Sidebar"));
    expect(Number(panel.style.flexGrow)).toBe(width);
    expect(scroller.scrollTop).toBe(42);
    expect(
      screen.getByRole("treeitem", { name: "Research desk", expanded: true }),
    ).toBeVisible();
    expect(
      screen.getByRole("treeitem", { name: "Market Monitor", current: "page" }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("/app/monitor?tab=overview");
  });

  it("opens the navigation drawer and returns focus to Menu on Escape", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const user = userEvent.setup();
    // jsdom does not dispatch the animation end that releases Radix's focus scope.
    const style = document.createElement("style");
    style.textContent =
      "[data-vaul-drawer], [data-vaul-overlay] { animation-name: none !important; }";
    document.head.append(style);
    mount(true);
    const menu = screen.getByRole("button", { name: "Menu" });
    expect(screen.getByRole("button", { name: "Search" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Apps" })).toBeVisible();
    await user.click(menu);
    const drawer = within(screen.getByRole("dialog", { name: "Menu" }));
    expect(drawer.getByRole("link", { name: "Widgets" })).toBeVisible();
    expect(
      drawer.getByRole("treeitem", { name: "Market Monitor", current: "page" }),
    ).toBeVisible();
    const library = drawer.getByRole("button", { name: "Library" });
    library.focus();
    await user.keyboard(" ");
    expect(drawer.queryByRole("link", { name: "Widgets" })).toBeNull();
    await user.keyboard("{Enter}");
    expect(drawer.getByRole("link", { name: "Widgets" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(menu).toHaveFocus());
    style.remove();
  });
});
