import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { WorkspaceLayout } from "~/components/LayoutAuth/WorkspaceLayout";
import { useCopilotStore } from "~/lib/state/copilot";
import useAuthKeyPresses from "~/hooks/useAuthKeyPresses";
import { MobileProvider, useMobile } from "~/lib/providers/MobileProvider";

vi.mock("react-resizable-panels", () =>
  vi.importActual(
    "../../../../node_modules/react-resizable-panels/dist/react-resizable-panels.browser.development.js",
  ),
);
vi.mock("~/components/DataConnectors/Providers/DataConnectorContext", () => ({
  useDataConnectorContext: () => ({ setOpen: vi.fn() }),
}));
vi.mock("~/api/dashboard.api", () => ({ saveDashboards: vi.fn() }));
vi.mock("~/components/LayoutAuth/OuterComponents", () => ({ default: () => null }));
vi.mock("~/components/LayoutAuth/BottomRightButtons", () => ({ default: () => null }));
vi.mock("~/components/LayoutAuth/Search/SearchDialog", () => ({ default: () => null }));
vi.mock("~/components/LayoutAuth/AuthSidebar", () => ({
  default: () => <nav>Workspace navigation</nav>,
}));
vi.mock("~/components/General/GroupContext", () => ({
  default: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("~/components/AI", () => ({
  CopilotChatErrorBoundary: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("~/components/AI/CopilotChat", () => ({
  default: () => <span>Copilot chat</span>,
}));
vi.mock("~/lib/contexts/CopilotChatContext", () => ({
  CopilotProvider: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("~/components/AI/hooks/useCopilotAvailable", () => ({
  useCopilotAvailable: () => true,
  isCopilotAvailable: () => true,
}));
vi.mock("~/components/AI/hooks/useStreaming", () => ({
  useStreamingStore: { getState: () => ({ dispatch: vi.fn() }) },
}));

function Origin() {
  useAuthKeyPresses(
    useMobile((s) => (s.isMobile ? s.toggleMobileCopilotDrawer : undefined)),
  );
  const [branch, open] = useState(false);
  return (
    <>
      <button onClick={() => open(true)}>Explore observation</button>
      {branch &&
        createPortal(
          <button>Income branch</button>,
          document.getElementById("workarea")!,
        )}
    </>
  );
}

function resize(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  fireEvent(window, new Event("resize"));
}

it("preserves the mounted origin, portal, focus and desktop panel sizes when the mobile chrome takes over", async () => {
  vi.useFakeTimers();
  const originalWidth = window.innerWidth;
  try {
    resize(800);
    render(
      <MemoryRouter>
        <MobileProvider>
          <WorkspaceLayout>
            <Origin />
          </WorkspaceLayout>
        </MobileProvider>
      </MemoryRouter>,
    );
    const trigger = screen.getByText("Explore observation");
    fireEvent.click(trigger);
    const branch = screen.getByText("Income branch");
    branch.focus();
    const area = screen.getByRole("main");
    const sizes = () =>
      [...document.querySelectorAll<HTMLElement>("[data-panel]")].map(
        (panel) => panel.style.flexGrow,
      );
    const desktopSizes = sizes();
    expect(desktopSizes).toHaveLength(4);
    await act(() => vi.advanceTimersByTimeAsync(500));
    const writes = vi.spyOn(Storage.prototype, "setItem");
    for (const width of [700, 800]) {
      resize(width);
      await act(() => vi.advanceTimersByTimeAsync(500));
      if (width === 700) {
        const persisted = localStorage.getItem("react-resizable-panels:persistence-2");
        expect(persisted).toBeTruthy();
        fireEvent.keyDown(document, { ctrlKey: true, keyCode: 85 });
        expect(screen.getByText("Copilot chat")).toBeVisible();
        expect(useCopilotStore.getState().isFullscreen).toBe(false);
        fireEvent.keyDown(document, { metaKey: true, keyCode: 85 });
        expect(screen.queryByText("Copilot chat")).toBeNull();
        expect(writes).not.toHaveBeenCalled();
        // Fullscreen is shared with desktop controls, including keyboard shortcuts.
        for (const fullscreen of [true, false]) {
          act(() => useCopilotStore.getState().setIsFullscreen(fullscreen));
          await act(() => vi.advanceTimersByTimeAsync(500));
          expect(sizes()).toEqual(desktopSizes);
          expect(localStorage.getItem("react-resizable-panels:persistence-2")).toBe(
            persisted,
          );
        }
        expect(writes.mock.calls.every(([key]) => key === "copilot")).toBe(true);
        writes.mockClear();
      }
      expect(Boolean(screen.queryByRole("button", { name: "Menu" }))).toBe(
        width === 700,
      );
      expect(screen.getByRole("main")).toBe(area);
      expect(area).toContainElement(branch);
      expect(branch).toHaveFocus();
      expect(screen.getByText("Explore observation")).toBe(trigger);
      expect(sizes()).toEqual(desktopSizes);
    }
    expect(writes).not.toHaveBeenCalled();
  } finally {
    resize(originalWidth);
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
