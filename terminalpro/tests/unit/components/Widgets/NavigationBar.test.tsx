import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import NavigationBar from "~/components/Widgets/ui/NavigationBar";

vi.mock("~/components/Widget.context", () => ({
  useWidgetContext: () => ({
    widget: {
      storage: {
        tabs: [
          { id: "summary", name: "Summary" },
          { id: "income", name: "Income" },
        ],
      },
    },
    widgetRef: { current: {} },
    activeDashboardId: "monitor",
    isShared: true,
  }),
}));

it("identifies the current dashboard view after a click or native shortcut", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/app/monitor?tab=summary"]}>
      <NavigationBar />
    </MemoryRouter>,
  );
  expect(
    screen.getByRole("button", { name: "Summary", current: "page" }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Income" }));
  expect(screen.getByRole("button", { name: "Income", current: "page" })).toBeVisible();
  await user.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(
    screen.getByRole("button", { name: "Summary", current: "page" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Manage tabs" })).toBeDisabled();
});
