import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  MacroContext,
  type VerifiedMacro,
} from "~/components/Widgets/Monitor/macroContext";
import { req } from "./example";

const { start, end } = req.window;
const event = {
  series: "Index",
  time: "2026-03-03T10:00:00+01:00",
  period: "February",
  unit: "Percent",
  definition: "YoY",
  actual: "3.2",
  prior: "3.1",
  revision: "3.4",
  consensus: [
    {
      time: "2026-03-03T08:00:00Z",
      value: "3.0",
      definition: "YoY",
      period: "February",
      unit: "Percent",
    },
  ],
  checkedSurprise: "0.2",
};
const data: VerifiedMacro = {
  evaluationId: "test",
  receipt: "r",
  basis: "nominal",
  day: end,
  tenors: [
    { months: 120, day: end, basis: "nominal", percent: "4" },
    { months: 60, day: start, basis: "nominal", percent: "3" },
    { months: 24, day: end, basis: "nominal", percent: "2" },
  ],
  releases: [event],
};
function show(verified: VerifiedMacro) {
  return render(
    <MacroContext verified={verified} evaluationId="test" window={req.window}>
      Rate changes
    </MacroContext>,
  );
}
it("orders matched nominal maturities with holes, rejecting real yields and stale evaluations", () => {
  const view = show(data);
  const table = screen.getByRole("table", { name: /nominal/i });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((n) => n.textContent),
  ).toEqual(["2Y", "5Y", "10Y"]);
  expect(table.textContent).toContain("—");
  expect(view.container.querySelector("line")).toBeNull();
  view.unmount();
  const invalid = show({
    ...data,
    tenors: data.tenors.map((t) => (t.months === 24 ? { ...t, basis: "real" } : t)),
  });
  expect(invalid.container.textContent).toContain("Rate changes");
  expect(screen.queryByRole("button", { name: "Curve" })).toBeNull();
  invalid.unmount();
  show({ ...data, evaluationId: "prior" });
  expect(screen.queryByRole("button", { name: "Releases" })).toBeNull();
});
it("orders by instant, preserving the initial surprise and withholding late or incompatible forecasts", () => {
  const estimate = event.consensus[0];
  show({
    ...data,
    releases: [
      {
        ...event,
        series: "Late",
        time: "2026-03-03T09:30:00Z",
        consensus: [{ ...estimate, time: "2026-03-03T09:30:00Z" }],
      },
      {
        ...event,
        series: "Mismatch",
        time: "2026-03-03T09:45:00Z",
        consensus: [{ ...estimate, definition: "MoM" }],
      },
      {
        ...event,
        consensus: [
          estimate,
          { ...estimate, value: "2.5", time: "2026-03-03T07:00:00Z" },
        ],
      },
    ],
  });
  fireEvent.click(screen.getByRole("button", { name: "Releases" }));
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows[0].textContent).toContain("Index");
  expect(rows[0].textContent).toContain("+0.2 percentage points");
  expect(rows[0].textContent).toContain("3.4");
  expect(rows[1].textContent).toContain("No earlier consensus");
  expect(rows[2].textContent).toContain("Definition mismatch");
  expect(rows[2].textContent).not.toContain("+0.2");
});
