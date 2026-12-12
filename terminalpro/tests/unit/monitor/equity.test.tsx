import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { project } from "~/components/Widgets/Monitor/display";
import { equitiesView } from "~/components/Widgets/Monitor/Equities";
import { end, example, req, start, unknown } from "./example";

function setup() {
  const snapshot = example("return_pct", ["4", "5"], "25", "100 × (5 / 4 − 1) %");
  const request = { ...req, members: ["A", "B", "C"], active: ["A", "B", "C"] };
  const first = snapshot.findings[0];
  const excluded = { instrument: "C", reason: "missing_endpoint" };
  snapshot.cohorts.push({
    members: request.members,
    start,
    end,
    basis: "splits_only",
    membership: unknown,
    included: ["A", "B"],
    exclusions: [excluded],
    horizon: "window",
  });
  snapshot.observations.push(
    ...snapshot.observations.map((o, i) => ({
      ...o,
      key: `b${i}`,
      amount: i ? "3" : "4",
      candidate: { ...o.candidate, key: "B", identifier: "B" },
    })),
  );
  snapshot.capabilities.push(
    ...snapshot.capabilities.map((c) => ({ ...c, instrument: "B" })),
  );
  if (first.status !== "checked") throw Error();
  const operands = snapshot.observations.map((o) => ({
    observation_key: o.key,
    amount: o.amount,
    factor: "1",
  }));
  for (const [instrument, method_id, value, expression] of [
    ["A", "return_pct", "25", first.expression],
    ["B", "return_pct", "-25", "100 × (3 / 4 − 1) %"],
    ["watchlist:stock", "advancing", "1", "count(advancing) = 1 of 2"],
    ["watchlist:stock", "unchanged", "0", "count(unchanged) = 0 of 2"],
    ["watchlist:stock", "declining", "1", "count(declining) = 1 of 2"],
    ["watchlist:stock", "excluded", "1", "3 − 2"],
  ])
    snapshot.findings.push({
      ...first,
      method_id,
      mark: { ...first.mark, instrument, scope: "cohort", measure: method_id },
      value,
      independent: value,
      expression,
      exclusions: [excluded],
      operands:
        instrument === "A"
          ? operands.slice(0, 2)
          : instrument === "B"
            ? operands.slice(2)
            : operands,
    });
  return {
    request,
    snapshot,
    projection: project(snapshot, "native", request),
    change: vi.fn(),
    select: vi.fn(),
    inspect: vi.fn(),
    openIssuer: vi.fn(),
  };
}
it("bounds listing closes and returns to the window and opens a stock", () => {
  const input = setup();
  const view = equitiesView(input);
  expect(view.rows[0]).toMatchObject({
    group: "Stocks",
    last: "5.00",
    window: "+25.00%",
    trend: [4, 5],
    date: end,
  });
  expect(view.rows[0].unit).toContain("USD");
  expect(view.rows[0].name).toContain("Firm");
  render(
    <>
      {view.heading}
      {view.detail}
    </>,
  );
  fireEvent.click(screen.getByText("Annual review"));
  expect(input.openIssuer).toHaveBeenCalledWith("annual_review", "A");
  input.request.window = { ...req.window, start: end };
  expect(equitiesView(input).rows[0].trend).toEqual([5]);
});
it("ranks around zero, inspects exact moves and separates exclusions", () => {
  const input = setup();
  const { container } = render(equitiesView(input).context);
  expect(
    [...container.querySelectorAll("[data-rank]")].map((e) =>
      e.getAttribute("data-rank"),
    ),
  ).toEqual(["up", "down"]);
  fireEvent.click(screen.getByText("-25.00%"));
  expect(input.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ label: "-25.00" }),
  );
  fireEvent.click(screen.getByText("Breadth"));
  expect(container.textContent).toContain("Watchlist breadth");
  expect(container.textContent).toContain("Advancing 1 / 2");
  expect(container.textContent).toContain("C · missing endpoint");
  expect(screen.queryByText("Sectors")).toBeNull();
});
it("withholds unmatched relative returns", () => {
  const input = setup();
  input.request.comparison = "B";
  const { container } = render(equitiesView(input).heading);
  expect(container.textContent).toContain("B");
  expect(container.textContent).toContain("Comparison unavailable");
});
it("uses only validated positive classified weight and labels omissions", () => {
  const input = setup();
  const evidence = {
    evaluationId: input.snapshot.evaluation_id,
    classificationDate: start,
    receipt: "r",
    measure: "Float",
    weights: [
      { instrument: "A", sector: "Tech", amount: "2" },
      { instrument: "B", sector: "Energy", amount: "1" },
      { instrument: "C", sector: null, amount: "0.5" },
    ],
  };
  const { container, rerender } = render(equitiesView(input, evidence).context);
  fireEvent.click(screen.getByText("Sectors"));
  expect(container.textContent).toContain("Float");
  expect(container.textContent).toContain("Excluded weight 0.5");
  expect(container.textContent).toContain("2026-03-02");
  expect(container.textContent).toContain("Tech");
  evidence.weights[0].amount = "-2";
  rerender(equitiesView(input, evidence).context);
  expect(screen.queryByText("Sectors")).toBeNull();
});
it("ties the relative return to two indexed endpoints and changes the benchmark", () => {
  const input = setup();
  input.request.comparison = "B";
  const { snapshot } = input;
  const first = snapshot.findings[0];
  if (first.status !== "checked") throw Error();
  for (const [instrument, indices, value, expression] of [
    ["A", [0], "100", "100 × 4 / 4"],
    ["A", [0, 1], "125", "100 × 5 / 4"],
    ["B", [2], "100", "100 × 4 / 4"],
    ["B", [2, 3], "75", "100 × 3 / 4"],
    ["A", [0, 1, 2, 3], "50", "100 × (5 / 4 − 3 / 4) pp"],
  ] as const) {
    const method_id = indices.length === 4 ? "relative_pp" : "indexed";
    snapshot.findings.push({
      ...first,
      method_id,
      mark: {
        ...first.mark,
        instrument,
        scope: "comparison",
        measure: method_id,
        observed: indices.length === 1 ? start : end,
      },
      value,
      independent: value,
      expression,
      operands: indices.map((i) => {
        const o = snapshot.observations[i];
        return { observation_key: o.key, amount: o.amount, factor: "1" };
      }),
    });
  }
  input.projection = project(snapshot, "native", input.request);
  render(equitiesView(input).heading);
  fireEvent.click(screen.getByText("Base 100 · 2026-03-02 – 2026-03-03 · +50.00 pp"));
  expect(input.inspect).toHaveBeenCalledWith(expect.objectContaining({ unit: "pp" }));
  fireEvent.change(screen.getByLabelText("Benchmark"), { target: { value: "" } });
  expect(input.change).toHaveBeenCalledWith({ view: { comparison: null } });
});
it("withholds fractions when no member qualifies", () => {
  const input = setup();
  const group = input.snapshot.cohorts[0];
  group.included = [];
  group.exclusions = group.members.map((instrument) => ({
    instrument,
    reason: "stale",
  }));
  input.projection = project(input.snapshot, "native", input.request);
  const { container } = render(equitiesView(input).context);
  fireEvent.click(screen.getByText("Breadth"));
  expect(container.textContent).toContain("Excluded 3");
  expect(container.textContent).not.toContain("/ 0");
  fireEvent.change(screen.getByLabelText("Ranking horizon"), {
    target: { value: "previous" },
  });
  expect(input.change).toHaveBeenCalledWith({ view: { horizon: "previous" } });
});
it("groups funds and cash indices separately and withholds issuer actions", () => {
  const input = setup();
  for (const { candidate } of input.snapshot.observations) {
    if (candidate.kind === "listing")
      candidate.instrument_type = candidate.key === "A" ? "index" : "fund";
  }
  input.projection = project(input.snapshot, "native", input.request);
  const view = equitiesView(input);
  expect(view.rows.map((r) => r.group)).toEqual([
    "Funds",
    "Cash indices",
    "Unresolved",
  ]);
  expect(view.detail).toBeNull();
});
