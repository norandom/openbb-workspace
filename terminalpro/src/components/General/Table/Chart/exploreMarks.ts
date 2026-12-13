import type { BarSeriesOption, EChartsOption, LineSeriesOption } from "echarts";
import { seriesKey } from "~/lib/exploration/alignment";
import {
  type MarkBinding,
  reviseSelection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import { rowMark } from "./ExploreLinks";
import { comparisonMarks } from "./exploreComparisonMarks";

type Cartesian = Extract<ApplicationChartReady, { kind: "cartesian" }>;
type Series = LineSeriesOption | BarSeriesOption;
const incompatible =
  "This chart cannot bind every plotted value to its source observations.";
const unsupported =
  "This aggregation requires a verified method for the selected observations.";

function sourceBinding(
  rows: SourceRow[],
  value: number,
  endpoint?: string,
): MarkBinding | undefined {
  const chosen = endpoint === "last" ? rows.at(-1) : rows[0];
  if (!chosen || Number(chosen.amount) !== value) return;
  if (!endpoint && rows.length !== 1) return;
  const [first, ...others] = rows;
  return {
    markId: endpoint
      ? JSON.stringify([endpoint, rows.map((row) => row.ref.rowId)])
      : rowMark(chosen.ref.rowId),
    refs: [first.ref, ...others.map((row) => row.ref)],
    method: null,
  };
}

function seriesBindings(
  ready: Cartesian,
  series: Series,
  sources: Map<string, SourceRow>,
  endpoint?: string,
) {
  const id = String(series.id);
  if (!Array.isArray(series.data) || series.data.length !== ready.snapshot.rows.length)
    return;
  const bindings: (MarkBinding | null)[] = [];
  for (const row of ready.snapshot.rows) {
    const value = row.values[id];
    if (value == null) {
      bindings.push(null);
      continue;
    }
    const origin = ready.valueOrigins?.[row.id]?.[id];
    if (!origin || origin.kind !== "source") return;
    const rows: SourceRow[] = [];
    for (const rowId of origin.sourceRowIds) {
      const source = sources.get(rowId);
      if (!source || seriesKey(source.ref) !== origin.sourceColumnId) return;
      rows.push(source);
    }
    const binding = sourceBinding(rows, value, endpoint);
    if (!binding) return;
    bindings.push(binding);
  }
  return bindings;
}

export function projectExploreMarks(
  ready: ApplicationChartReady,
  family: string,
  view: SelectionView,
) {
  if (
    (ready.kind === "cartesian" || ready.kind === "xy" || ready.kind === "heatmap") &&
    ready.comparison
  )
    return comparisonMarks(ready, ready.comparison, view);
  if (
    ready.kind !== "cartesian" ||
    !["line", "groupedBar", "groupedColumn"].includes(family)
  )
    return { reason: incompatible };
  const setup = ready.setupProps.value;
  const endpoint = setup.aggregate ? setup.aggregationMethod : undefined;
  if (endpoint && endpoint !== "first" && endpoint !== "last")
    return { reason: unsupported };
  const sources = new Map(view.rows.map((row) => [row.ref.rowId, row]));
  const series = ready.options.series as Series[];
  const bySeries = new Map<string, (MarkBinding | null)[]>();
  const all: MarkBinding[] = [];
  const units = new Set<string>();
  for (const item of series) {
    if (String(item.id).startsWith("openbb-mini-")) continue;
    const bindings = seriesBindings(ready, item, sources, endpoint);
    if (!bindings) return { reason: incompatible };
    bySeries.set(String(item.id), bindings);
    for (const binding of bindings) {
      if (!binding) continue;
      const ref = binding.refs[0];
      units.add(JSON.stringify([ref.unit, ref.currency, ref.scale, ref.basis]));
      all.push(binding);
    }
  }
  if (units.size > 1)
    return {
      reason:
        "These series require compatible units, currency, scale and basis on a shared axis.",
    };
  const marks = reviseSelection(view, {
    rows: view.rows,
    rowIds: [...sources.keys()],
    bindings: all,
  });
  if (marks.status !== "ready" || marks.bindings.length !== all.length)
    return { reason: incompatible };
  return {
    marks,
    bySeries,
    label:
      endpoint &&
      (endpoint === "first"
        ? "First observation in group"
        : "Last observation in group"),
  };
}

export function bindExploreOptions(
  options: EChartsOption,
  bySeries: Map<string, (MarkBinding | null)[]>,
  eventId: (markId: string) => string,
  selected: ReadonlySet<string>,
): EChartsOption {
  const series = (options.series as Series[]).map((item) => {
    const bindings = bySeries.get(String(item.id));
    if (!bindings) return item;
    const data = item.data?.map((value, i) => {
      const binding = bindings[i];
      if (!binding) return value;
      const datum =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? value
          : { value };
      const active = binding.refs.some((ref) => selected.has(ref.rowId));
      return {
        ...datum,
        id: eventId(binding.markId),
        ...(active && {
          itemStyle: {
            ...("itemStyle" in datum ? datum.itemStyle : {}),
            borderColor: options.textStyle?.color ?? "#51d6dc",
            borderWidth: 3,
          },
          symbolSize: 12,
        }),
      };
    });
    return {
      ...item,
      ...(item.type === "line" && {
        showSymbol: true,
        showAllSymbol: true,
        symbol: item.symbol === "none" ? "circle" : item.symbol,
        symbolSize: item.symbolSize || 7,
      }),
      data,
    } as Series;
  });
  return { ...options, series };
}
