import { readChartPalette } from "~/components/Widgets/Monitor/chartPalette";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { EChartsHostProps } from "~/components/General/Table/Chart/echarts/EChartsHost";
import { project } from "~/components/Widgets/Monitor/display";
import { useHistory } from "~/components/Widgets/Monitor/History";
import {
  checkedDatum,
  historyOptions,
  historyPoints,
} from "~/components/Widgets/Monitor/historyOptions";
import { end, example, req, revision, start } from "./example";

let host: EChartsHostProps;
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: (props: EChartsHostProps) => {
    host = props;
    return <div>Plot</div>;
  },
}));
const snapshot = example();
snapshot.observations[0].published = "2026-03-02T18:00:00Z";
const projection = project(snapshot, "native", req);
function Inspector({ data = projection, rev = revision }) {
  const { history, source, inspected } = useHistory(data, req, rev);
  return (
    <>
      {history}
      {source}
      <output>{inspected?.substitution}</output>
    </>
  );
}
function points() {
  return (
    host.options.series as {
      data: { id: string; value: number; symbolSize: number }[];
    }[]
  )[0].data;
}
it("links chronological marks and original amounts to checked evidence without altering cutoff", () => {
  const { rerender } = render(<Inspector />);
  expect(screen.getByText(/Inspected.*2026-03-03/)).toBeVisible();
  expect(screen.getByText("4.005")).toBeVisible();
  expect(points().map((p) => p.value)).toEqual([3, 4.005]);
  const old = points()[0].id;
  act(() => host.onDatumSelect?.(old));
  expect(screen.getByRole("button", { name: new RegExp(start) })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByText(/3 × 1 ≈/)).toBeVisible();
  expect(points()[0].symbolSize).toBeGreaterThan(points()[1].symbolSize);
  expect(screen.getByText(/Published.*2026-03-02T18:00:00Z/)).toBeVisible();
  expect(screen.getByText(/Acquired.*2026-03-03T22:00:00Z/)).toBeVisible();
  const fresh = { ...snapshot, revision: "b".repeat(64) };
  rerender(<Inspector data={project(fresh, "native", req)} rev={fresh.revision} />);
  act(() => host.onDatumSelect?.(old));
  expect(screen.getByRole("button", { name: new RegExp(end) })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(req.window.cutoff).toBe("2026-03-03T22:00:00Z");
});
it("keeps a selectable dated table after chart failure", () => {
  render(<Inspector />);
  act(() => host.onError?.(Error("failed")));
  expect(screen.getByText(/Chart unavailable/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(start) }));
  expect(screen.getByText(/Inspected.*2026-03-02/)).toBeVisible();
});
it("preserves internal gaps only for known scheduled sessions", () => {
  const data = example();
  for (const o of data.observations) o.calendar = "cal";
  data.observations[0].observed = "2026-03-01";
  const request = { ...req, window: { ...req.window, start: "2026-03-01" } };
  const displays = project(data, "native", request);
  function Gap({ known }: { known: boolean }) {
    return useHistory(
      displays,
      request,
      revision,
      known
        ? [
            {
              key: "cal",
              revision: "r",
              zone: "UTC",
              cadence: "Daily",
              start: "2026-03-01",
              end,
              sessions: ["2026-03-01", start, end],
              holidays: [],
              delay_seconds: 0,
            },
          ]
        : [],
    ).history;
  }
  const { rerender } = render(<Gap known={false} />);
  expect(points()).toHaveLength(2);
  rerender(<Gap known />);
  expect(points()[1]).toBe("-");
});
it("binds both indexed series to their own original close and checked substitution", () => {
  const data = example("indexed", ["2", "3"], "150", "100 × 3 / 2");
  const request = { ...req, comparison: "B", members: ["A", "B"], active: ["A", "B"] };
  const first = data.findings[0];
  first.mark.scope = "comparison";
  first.mark.measure = "indexed";
  const second = structuredClone(first);
  second.mark.instrument = "B";
  if (second.status !== "checked") throw Error("missing fixture finding");
  for (const op of second.operands) op.observation_key += "b";
  data.findings.push(second);
  data.capabilities.push(...data.capabilities.map((c) => ({ ...c, instrument: "B" })));
  data.observations.push(
    ...data.observations.map((o) => ({
      ...o,
      key: `${o.key}b`,
      candidate: { ...o.candidate, key: "B" },
    })),
  );
  const displays = project(data, "native", request);
  function Comparison() {
    const { history, source, inspected } = useHistory(displays, request, revision);
    return (
      <>
        {history}
        {source}
        <output>
          {inspected?.mark.instrument} {inspected?.substitution}
        </output>
      </>
    );
  }
  render(<Comparison />);
  expect(host.options.series).toHaveLength(2);
  expect(screen.getAllByText("3")).toHaveLength(2);
  expect(points()[0].value).toBe(150);
  fireEvent.click(screen.getByRole("button", { name: /^B ·/ }));
  expect(screen.getByText(/B 100 × 3 .*150.00 index/)).toBeVisible();
});
it("rejects mismatched chart keys, coordinates and rendered labels", () => {
  const point = historyPoints(projection, req, revision)[0];
  const series = historyOptions([point], point.id, readChartPalette())?.series as {
    data: Parameters<typeof checkedDatum>[1][];
  }[];
  const datum = series[0].data[0];
  expect(checkedDatum(point, datum)).toBe(true);
  for (const changed of [
    { id: "wrong" },
    { value: 100 },
    { label: { ...datum.label, formatter: "wrong" } },
    { tooltip: { formatter: () => "wrong" } },
  ]) {
    expect(checkedDatum(point, { ...datum, ...changed })).toBe(false);
  }
});
