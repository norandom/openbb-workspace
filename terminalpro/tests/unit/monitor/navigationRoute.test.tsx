import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { expect, it, vi } from "vitest";
import TabPage from "~/routes/tab";
import { provision } from "./navigationFixture";

const data = provision();
Object.assign(data.widgets[0].storage.monitor, { active_role: "commodities" });
const shell = {
  items: { outer: { data } },
  getLastInnerTab: () => "01-macro",
  updateTabParams: vi.fn(),
  updateTabData: vi.fn(),
};
vi.mock("~/lib/state/app", () => ({
  useAppStore: { getState: () => shell },
  useShallowAppStore: (select) => select(shell),
}));
vi.mock("~/lib/state/sharedApp", () => ({
  useShallowSharedAppStore: (select) => select({ sharedItems: {} }),
}));
vi.mock("~/lib/state/theme", () => ({
  useThemeStore: { getState: () => ({ setPendingExport: vi.fn() }) },
}));
vi.mock("~/lib/utils", () => ({ resolveInnerTabParams: vi.fn() }));
vi.mock("~/components/General/EmptyDashboardCTA", () => ({ default: () => null }));
vi.mock("~/components/General/SearchResultsNotFound", () => ({ default: () => null }));
vi.mock("~/routes/AuthedAppNotFound", () => ({
  default: () => <div>Missing dashboard</div>,
}));
vi.mock("~/components/GridLayout", () => ({ default: ({ children }) => children }));
vi.mock("~/components/Widget", () => ({
  WidgetWrapper: ({ uuid, activeDashboardId }) => (
    <span>
      {activeDashboardId}/{uuid}
    </span>
  ),
}));
function Dashboard() {
  const go = useNavigate();
  return (
    <>
      <button type="button" onClick={() => go("?tab=02-equities")}>
        Equities
      </button>
      <button type="button" onClick={() => go(-1)}>
        Back
      </button>
      <button type="button" onClick={() => go("?tab=other")}>
        Invalid
      </button>
      <button type="button" onClick={() => go("/app/absent?tab=01-macro")}>
        Denied
      </button>
      <TabPage />
    </>
  );
}
it("uses the saved role before shell defaults and fails closed on unknown links", () => {
  render(
    <MemoryRouter initialEntries={["/app/outer"]}>
      <Routes>
        <Route path="/app/:id" element={<Dashboard />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText("outer/instance-03-commodities")).toBeTruthy();
  fireEvent.click(screen.getByText("Equities"));
  expect(screen.getByText("outer/instance-02-equities")).toBeTruthy();
  expect(screen.queryByText("outer/instance-03-commodities")).toBeNull();
  fireEvent.click(screen.getByText("Back"));
  expect(screen.getByText("outer/instance-03-commodities")).toBeTruthy();
  fireEvent.click(screen.getByText("Invalid"));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText(/outer\//)).toBeNull();
  fireEvent.click(screen.getByText("Denied"));
  expect(screen.getByText("Missing dashboard")).toBeTruthy();
  expect(shell.updateTabData).not.toHaveBeenCalled();
});
