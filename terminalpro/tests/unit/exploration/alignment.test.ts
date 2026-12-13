import { expect, it } from "vitest";
import { comparisonMarks } from "~/components/General/Table/Chart/exploreComparisonMarks";
import { alignSeries, seriesKey } from "~/lib/exploration/alignment";
import { createSelection } from "~/lib/exploration/selection";
import { explorationFixtures } from "./fixtures";

const { paired } = explorationFixtures;
const rows = [...paired.left, ...paired.right].map((row) => ({
  ...row,
  ref: { ...row.ref, frequency: paired.frequency },
}));
function align(input = rows) {
  return alignSeries(input, [seriesKey(input[0].ref), seriesKey(input.at(-1)!.ref)]);
}

it("joins only exact dates, preserving the union and the source of each coordinate", () => {
  const result = align();
  expect(result.status).toBe("ready");
  if (result.status !== "ready") throw Error("missing comparison");
  expect(
    result.dates.map(({ period, left, right }) => [
      period,
      left?.ref.rowId,
      right?.ref.rowId,
    ]),
  ).toEqual([
    ["2024-02-28", "yield:0228", "gold:0228"],
    ["2024-02-29", "yield:0229", undefined],
    ["2024-03-01", undefined, "gold:0301"],
    ["2024-03-04", "yield:0304", "gold:0304"],
  ]);
  expect([result.matched, result.leftOnly, result.rightOnly]).toEqual([2, 1, 1]);
  expect(result.sameScale).toBe(false);
  expect(result.heatmapCompatible).toBe(false);
});

it("reports all observations unmatched when filtering removes an entire series", () => {
  const keys = [seriesKey(rows[0].ref), seriesKey(rows.at(-1)!.ref)];
  const result = alignSeries(rows.slice(0, 3), keys, rows);
  expect(result).toMatchObject({
    status: "ready",
    matched: 0,
    leftOnly: 3,
    rightOnly: 0,
  });
  if (result.status === "ready")
    expect(result.dates.every((date) => !date.right)).toBe(true);
});

it("requires a declared common frequency, unambiguous dates and comparable heatmap measures", () => {
  for (const frequency of ["monthly", "", undefined]) {
    const changed = rows.map((r) =>
      r.ref.instrument === "GLD" ? { ...r, ref: { ...r.ref, frequency } } : r,
    );
    expect(seriesKey(changed.at(-1)!.ref)).not.toBe(seriesKey(rows.at(-1)!.ref));
    expect(
      alignSeries(changed, [seriesKey(changed[0].ref), seriesKey(changed.at(-1)!.ref)]),
    ).toMatchObject({
      status: "unavailable",
      reason: expect.stringMatching(/frequency/i),
    });
  }
  expect(align([rows[0], ...rows])).toMatchObject({
    status: "unavailable",
    reason: expect.stringMatching(/multiple/i),
  });
  const comparable = rows.map((r) =>
    r.ref.instrument === "GLD"
      ? {
          ...r,
          ref: {
            ...rows[0].ref,
            instrument: "SECOND",
            period: r.ref.period,
            rowId: r.ref.rowId,
          },
        }
      : r,
  );
  expect(align(comparable)).toMatchObject({ status: "ready", heatmapCompatible: true });
});

it("withholds altered plotted coordinates and filled gaps even with authentic source IDs", () => {
  const sources = rows.map((r) => ({
    ...r,
    ref: {
      ...r.ref,
      field: "close",
      unit: "percent",
      basis: "reported",
      currency: null,
    },
  }));
  const keys = [seriesKey(sources[0].ref), seriesKey(sources.at(-1)!.ref)];
  const comparison = alignSeries(sources, keys);
  if (comparison.status !== "ready") throw Error("missing comparison");
  const view = createSelection({
    revision: "compare",
    rows: sources,
    rowIds: sources.map((r) => r.ref.rowId),
    bindings: [],
  });
  if (view.status !== "ready") throw Error(view.reason);
  const series = keys.map((id, i) => ({
    type: "line",
    id,
    data: comparison.dates
      .map((d, index) => [index, (i === 0 ? d.left : d.right)?.amount ?? null])
      .map(([index, v]) => [index, v === null ? null : Number(v)]),
  }));
  const snapshot = {
    rows: comparison.dates.map((date, i) => ({
      id: date.period,
      category: date.period,
      values: { [keys[0]]: series[0].data[i][1], [keys[1]]: series[1].data[i][1] },
    })),
  };
  const ready = {
    kind: "cartesian",
    snapshot,
    editor: {
      axes: {
        category: { fields: { value: { position: "bottom", type: "category" } } },
      },
    },
    options: { series },
  };
  const check = (input: unknown) =>
    comparisonMarks(input as Parameters<typeof comparisonMarks>[0], comparison, view);
  expect(check(ready).marks?.bindings).toHaveLength(6);
  series[0].data[0][1] = -1;
  expect(check(ready).reason).toMatch(/trace/);
  const cells = comparison.dates.flatMap((d, y) =>
    [d.left, d.right].map((r, x) => ({
      id: JSON.stringify([d.period, keys[x]]),
      value: r ? [x, y, Number(r.amount)] : [x, y],
    })),
  );
  const heat = {
    kind: "heatmap",
    options: { series: [{ type: "custom", id: "heat", data: cells }] },
  };
  expect(check(heat).marks?.bindings).toHaveLength(6);
  cells[3].value.push(0);
  expect(check(heat).reason).toMatch(/trace/);
  cells[3].value.pop();
  cells[0].value[2] = 9;
  expect(check(heat).reason).toMatch(/trace/);
});
