import type {
  BarSeriesOption,
  CustomSeriesOption,
  LineSeriesOption,
  ScatterSeriesOption,
} from "echarts";
import { type SeriesAlignment, seriesKey } from "~/lib/exploration/alignment";
import {
  type MarkBinding,
  reviseSelection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import { rowMark } from "./ExploreLinks";
import { heatmapCellId } from "./echarts/heatmapCells";
import type { XyDatum } from "./echarts/xyTypes";

type Comparison = Extract<SeriesAlignment, { status: "ready" }>;
type Bounds = Map<string, (MarkBinding | null)[]>;
type ComparisonReady = Extract<
  ApplicationChartReady,
  { kind: "cartesian" | "xy" | "heatmap" }
>;
const mismatch = "The plotted comparison cannot be traced to its source observations.";

function binding(row: SourceRow | undefined): MarkBinding | null {
  return row ? { markId: rowMark(row.ref.rowId), refs: [row.ref], method: null } : null;
}

function overlayPoints(
  ready: Extract<ComparisonReady, { kind: "cartesian" }>,
  comparison: Comparison,
  series: LineSeriesOption | BarSeriesOption,
  side: number,
) {
  const axis = ready.editor.axes.category.fields.value;
  const horizontal = axis.position === "top" || axis.position === "bottom";
  const points: (MarkBinding | null)[] = [];
  if (!Array.isArray(series.data) || series.data.length !== comparison.dates.length)
    return;
  for (const [index, date] of comparison.dates.entries()) {
    const row = side === 0 ? date.left : date.right;
    const source = ready.snapshot.rows[index];
    const value = row ? Number(row.amount) : null;
    const coord = axis.type === "time" ? Date.parse(date.period) : index;
    const datum = series.data[index];
    const matches = Array.isArray(datum)
      ? datum[horizontal ? 0 : 1] === coord && datum[horizontal ? 1 : 0] === value
      : series.type === "bar" && axis.type === "category" && datum === value;
    if (
      source?.id !== date.period ||
      source.category !== date.period ||
      source.values[String(series.id)] !== value ||
      !matches
    )
      return;
    points.push(binding(row));
  }
  return points;
}

function overlay(ready: ComparisonReady, comparison: Comparison, bounds: Bounds) {
  if (ready.kind !== "cartesian") return false;
  const keys = comparison.series.map((row) => seriesKey(row.ref));
  for (const series of ready.options.series as LineSeriesOption[]) {
    if (String(series.id).startsWith("openbb-mini-")) continue;
    const index = keys.indexOf(String(series.id));
    if (index < 0 || bounds.has(String(series.id))) return false;
    const points = overlayPoints(ready, comparison, series, index);
    if (!points) return false;
    bounds.set(String(series.id), points);
  }
  return bounds.size === 2;
}

function scatter(ready: ComparisonReady, comparison: Comparison, bounds: Bounds) {
  const dates = new Map(comparison.dates.map((d) => [d.period, d]));
  const plotted = (ready.options.series as ScatterSeriesOption[]).filter(
    (s) => !String(s.id).startsWith("openbb-mini-"),
  );
  const [series] = plotted;
  if (
    plotted.length !== 1 ||
    series.type !== "scatter" ||
    !Array.isArray(series.data) ||
    series.data.length !== comparison.matched
  )
    return false;
  const bindings: MarkBinding[] = [];
  for (const point of series.data as unknown as XyDatum[]) {
    const date = dates.get(point?.metadata?.rowId);
    if (
      !date?.left ||
      !date.right ||
      point.metadata.x?.id !== seriesKey(date.left.ref) ||
      point.metadata.y?.id !== seriesKey(date.right.ref) ||
      point.metadata.category !== date.period ||
      !Array.isArray(point.value) ||
      point.value.length !== 2 ||
      point.value[0] !== Number(date.left.amount) ||
      point.value[1] !== Number(date.right.amount)
    )
      return false;
    const refs = [date.left.ref, date.right.ref] as const;
    bindings.push({
      markId: JSON.stringify(["pair", ...refs.map((ref) => ref.rowId)]),
      refs,
      method: null,
    });
  }
  bounds.set(String(series.id), bindings);
  return true;
}

function heatmap(ready: ComparisonReady, comparison: Comparison, bounds: Bounds) {
  const plotted = ready.options.series as CustomSeriesOption[];
  const [series] = plotted;
  const keys = comparison.series.map((row) => seriesKey(row.ref));
  if (
    plotted.length !== 1 ||
    series.type !== "custom" ||
    !Array.isArray(series.data) ||
    series.data.length !== 2 * comparison.dates.length
  )
    return false;
  const bindings: (MarkBinding | null)[] = [];
  for (const [i, cell] of series.data.entries()) {
    const x = i % 2;
    const y = Math.floor(i / 2);
    const date = comparison.dates[y];
    const row = x === 0 ? date.left : date.right;
    if (
      !cell ||
      typeof cell !== "object" ||
      !("id" in cell) ||
      cell.id !== heatmapCellId(date.period, keys[x]) ||
      !("value" in cell) ||
      !Array.isArray(cell.value) ||
      cell.value[0] !== x ||
      cell.value[1] !== y ||
      cell.value.length !== (row ? 3 : 2) ||
      (row && cell.value[2] !== Number(row.amount))
    )
      return false;
    bindings.push(binding(row));
  }
  bounds.set(String(series.id), bindings);
  return true;
}

export function comparisonMarks(
  ready: ComparisonReady,
  comparison: SeriesAlignment,
  view: SelectionView,
) {
  if (comparison.status !== "ready") return { reason: comparison.reason };
  if (ready.kind === "heatmap" && !comparison.heatmapCompatible)
    return {
      reason:
        "A heatmap requires distinct instruments with the same measure, units, currency, scale and basis.",
    };
  const visible = new Map(view.rows.map((row) => [row.ref.rowId, row]));
  for (const date of comparison.dates) {
    for (const row of [date.left, date.right]) {
      if (!row) continue;
      const source = visible.get(row.ref.rowId);
      if (
        !source ||
        source.amount !== row.amount ||
        source.sourceLink !== row.sourceLink ||
        source.ref.period !== date.period ||
        seriesKey(source.ref) !== seriesKey(row.ref)
      )
        return { reason: mismatch };
    }
  }
  const bySeries: Bounds = new Map();
  const project =
    ready.kind === "xy" ? scatter : ready.kind === "heatmap" ? heatmap : overlay;
  if (!project(ready, comparison, bySeries)) return { reason: mismatch };
  const bindings = [...bySeries.values()].flatMap((values) =>
    values.filter((b): b is MarkBinding => b !== null),
  );
  const marks = reviseSelection(view, {
    rows: view.rows,
    rowIds: view.rows.map((r) => r.ref.rowId),
    bindings,
  });
  if (marks.status !== "ready" || marks.bindings.length !== bindings.length)
    return { reason: mismatch };
  return {
    marks,
    bySeries,
    label: ready.kind === "xy" ? "Matched-date observations" : undefined,
    comparison,
  };
}
