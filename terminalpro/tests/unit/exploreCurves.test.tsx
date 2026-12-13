import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { MacroContext } from "~/components/Widgets/Monitor/macroContext";
import { Watchlist } from "~/components/Widgets/Monitor/Tables";
import { req } from "./monitor/example";

it("inspects both dated contributors at a real tenor and discloses a missing comparison", () => {
  const { start, end } = req.window;
  const tenors = [start, end].flatMap((day) =>
    [3, 12, 24].map((months) => ({
      months,
      day,
      basis: "nominal",
      percent: day === start && months === 12 ? null : day === start ? "3.85" : "4.10",
    })),
  );
  render(
    <MacroContext
      verified={{
        evaluationId: "test",
        receipt: "Treasury ledger",
        basis: "nominal",
        day: end,
        comparisonDay: start,
        tenors,
        releases: [],
      }}
      evaluationId="test"
      window={req.window}
    >
      Changes
    </MacroContext>,
  );
  fireEvent.click(screen.getByRole("button", { name: `Inspect 3M · ${end}` }));
  for (const text of [start, end, "3.85%", "4.10%", "Treasury ledger"])
    expect(screen.getByRole("status")).toHaveTextContent(text);
  fireEvent.click(screen.getByRole("button", { name: `Inspect 1Y · ${end}` }));
  expect(screen.getByRole("status")).toHaveTextContent("Comparison unavailable");
  expect(screen.queryByRole("button", { name: `Inspect 1Y · ${start}` })).toBeNull();
});

it("routes a compact trend and its instrument row to the same selection", async () => {
  const keyboard = userEvent.setup();
  const select = vi.fn();
  render(
    <Watchlist
      selected={null}
      onSelect={select}
      rows={[
        {
          id: "fred:DGS2",
          group: "Rates",
          name: "Two year",
          unit: "%",
          last: "4",
          previous: "—",
          window: "—",
          date: req.window.end,
          trend: [3, 4],
        },
      ]}
    />,
  );
  for (const name of ["DGS2", "Inspect trend for DGS2"]) {
    const button = screen.getByRole("button", { name });
    button.focus();
    expect(button).toHaveFocus();
    await keyboard.keyboard("{Enter}");
  }
  expect(select.mock.calls).toEqual([["fred:DGS2"], ["fred:DGS2"]]);
});
