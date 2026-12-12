import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { project } from "~/components/Widgets/Monitor/display";
import { macroView } from "~/components/Widgets/Monitor/Macro";
import { end, example, req, start, unknown } from "./example";

function setup() {
  const snapshot = example(
    "rate_bp",
    ["2", "2.05"],
    "5",
    "(2.05 × 100) − (2 × 100) bp",
  );
  const id = "fred:DFII10";
  const request = {
    ...req,
    role: "macro" as const,
    members: [id],
    active: [id],
    selected: id,
  };
  for (const c of snapshot.capabilities) c.instrument = id;
  for (const o of snapshot.observations) {
    Object.assign(o.candidate, {
      key: id,
      identifier: "DFII10",
      seasonal_adjustment: "Not Seasonally Adjusted",
    });
    o.calendar = "DFII10";
  }
  snapshot.findings[0].mark.instrument = id;
  snapshot.calendars.push({
    key: "DFII10",
    revision: "test",
    cadence: "Daily",
    zone: "UTC",
    start,
    end,
    sessions: [start, end],
    holidays: [],
    delay_seconds: unknown,
  });
  const change = vi.fn();
  const inspect = vi.fn();
  const view = () =>
    macroView({
      request,
      snapshot,
      projection: project(snapshot, "native", request),
      change,
      inspect,
      select: vi.fn(),
    });
  return { snapshot, request, view, change, inspect };
}

it("links a dated basis point move to checked evidence with FRED attribution", () => {
  const { view, inspect, snapshot } = setup();
  snapshot.observations.reverse();
  const { rows, context, heading, detail, footer } = view();
  expect(rows[0]).toMatchObject({
    last: "2.05",
    date: end,
    window: "+5.00 bp",
    trend: [2, 2.05],
  });
  const result = render(
    <>
      <h2>{heading}</h2>
      {context}
      {detail}
      {footer}
    </>,
  );
  expect(screen.getByRole("heading").textContent).toContain("Bank");
  const text = result.container.textContent;
  expect(text).toContain("Not Seasonally Adjusted");
  expect(text).toContain(
    "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.",
  );
  expect(text).toContain("nominal");
  expect(text).toContain("pre-release consensus");
  expect(text).toContain(start);
  expect(text).toContain(end);
  fireEvent.click(screen.getByRole("button", { name: /\+5.00 bp/ }));
  expect(inspect.mock.calls[0][0].mark.measure).toBe("window.rate_bp");
});
it("offers covered dates only by explicit choice when the schedule is missing", () => {
  const { view, request, snapshot, change } = setup();
  request.window = { ...req.window, start: "2025-12-01" };
  snapshot.findings = [];
  snapshot.failures.push({
    scope: "history",
    code: "unknown_schedule",
    instruments: request.members,
    retryable: false,
    retry_at: null,
  });
  render(view().context);
  expect(screen.getByText(/window change unavailable · unknown schedule/)).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /shared window/i }));
  expect(change).toHaveBeenCalledWith({ window: req.window });
});
it("never substitutes a lookback level or a defective change", () => {
  const { view, request, snapshot } = setup();
  Object.assign(snapshot.findings[0], { residual: "5" });
  expect(view().rows[0].window).toBe("—");
  request.window = { ...req.window, start: "2026-03-04", end: "2026-03-05" };
  expect(view().rows[0].last).toBe("—");
});
it("keeps Friday dates and the native prior interval on a weekly index", () => {
  const { view, request, snapshot } = setup();
  const id = "fred:NFCI";
  const cadence = "Weekly, Ending Friday";
  const first = "2026-02-20";
  const last = "2026-02-27";
  Object.assign(request, {
    selected: id,
    members: [id],
    active: [id],
    window: { ...req.window, start: first },
  });
  for (const c of snapshot.capabilities) c.instrument = id;
  for (const [i, o] of snapshot.observations.entries()) {
    Object.assign(o.candidate, { key: id, identifier: "NFCI", cadence });
    Object.assign(o, {
      calendar: "NFCI",
      cadence,
      unit: "Index",
      observed: i ? last : first,
      session: i ? last : first,
      published: "2026-03-02T09:00:00Z",
    });
  }
  Object.assign(snapshot.calendars[0], {
    key: "NFCI",
    cadence,
    start: first,
    end: last,
    sessions: [first, last],
  });
  const f = snapshot.findings[0];
  if (f.status !== "checked") throw new Error("Missing test finding");
  for (const op of f.operands) op.factor = "1";
  Object.assign(f, {
    method_id: "points",
    value: "0.05",
    independent: "0.05",
    expression: "2.05 − 2 points",
  });
  Object.assign(f.mark, { instrument: id, measure: "previous.points", observed: last });
  const { rows, detail } = view();
  expect(rows[0]).toMatchObject({
    date: last,
    previous: "+0.05 points from 2026-02-20",
    group: "Weekly, Ending Friday · Bank",
  });
  expect(render(detail).container.textContent).toContain("2026-03-02T09:00:00Z");
});
it("withholds a continuous trend over a missing scheduled observation", () => {
  const { view, snapshot, request } = setup();
  request.window = { ...req.window, start: "2026-02-27" };
  snapshot.calendars[0].sessions.unshift("2026-02-27");
  expect(view().rows[0].trend).toBeUndefined();
});
