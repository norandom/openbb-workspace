import type {
  EChartsOption,
  LineSeriesOption,
  XAXisComponentOption,
  YAXisComponentOption,
} from "echarts";
import type { SeriesAlignment } from "~/lib/exploration/alignment";
import { seriesKey } from "~/lib/exploration/alignment";
import type { ObservationRef } from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import { navigatorAxes } from "./echarts/cartesianNavigatorOverview";

function axisLabel(ref: ObservationRef) {
  return [
    ref.instrument,
    ref.currency !== ref.unit && ref.currency,
    ref.unit,
    `×${ref.scale}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function paddedLimit(value: number, padding: number) {
  const full = value + padding;
  if (!Number.isFinite(full)) return value;
  const rounded = Number(full.toPrecision(14));
  return Math.sign(rounded - value) === Math.sign(padding) ? rounded : full;
}

function scatterAxis<T extends XAXisComponentOption | YAXisComponentOption>(
  axis: T,
  name: string,
  gap: number,
  fixed: { min?: number; max?: number },
) {
  const min = Number(axis.min);
  const max = Number(axis.max);
  const padding = (max - min) * 0.07;
  const padded = Number.isFinite(padding) && padding > 0;
  return {
    ...axis,
    name,
    nameGap: Math.max(gap, axis.nameGap ?? 0),
    ...(padded && fixed.min === undefined && { min: paddedLimit(min, -padding) }),
    ...(padded && fixed.max === undefined && { max: paddedLimit(max, padding) }),
    ...(padded && { interval: undefined }),
  };
}

function scatterOptions(
  options: EChartsOption,
  ready: Extract<ApplicationChartReady, { kind: "xy" }>,
  labels: string[],
): EChartsOption {
  const axes = ready.xy.style.axes;
  const x = navigatorAxes(options.xAxis);
  const y = navigatorAxes(options.yAxis);
  const grid = navigatorAxes(options.grid);
  const right = y[0]?.position === "right";
  const top = x[0]?.position === "top";
  const side = right ? "right" : "left";
  const base = top ? "top" : "bottom";
  // Allow for the numeric ticks between their scale and its mandatory unit label.
  const layout = {
    ...grid[0],
    [side]: Math.max(58, Number(grid[0]?.[side]) || 0),
    [base]: Math.max(40, Number(grid[0]?.[base]) || 0),
  };
  return {
    ...options,
    grid: [layout, ...grid.slice(1)],
    xAxis: [scatterAxis(x[0], labels[0], 28, axes.x), ...x.slice(1)],
    yAxis: [
      scatterAxis(y[0], labels[1], 50, axes.y),
      ...y.slice(1),
    ] as EChartsOption["yAxis"],
  };
}

export function comparisonOptions(
  options: EChartsOption,
  ready: ApplicationChartReady,
  comparison: Extract<SeriesAlignment, { status: "ready" }>,
): EChartsOption {
  const labels = comparison.series.map((r) => axisLabel(r.ref));
  if (ready.kind === "xy") return scatterOptions(options, ready, labels);
  if (ready.kind !== "cartesian") return options;
  const vertical = ["top", "bottom"].includes(
    ready.editor.axes.category.fields.value.position,
  );
  const dimension = vertical ? "yAxis" : "xAxis";
  const axes = navigatorAxes(options[dimension] as EChartsOption["xAxis"]);
  const indexKey = vertical ? "yAxisIndex" : "xAxisIndex";
  const secondary = seriesKey(comparison.series[1].ref);
  const series = (options.series as LineSeriesOption[]).map((s) =>
    String(s.id).startsWith("openbb-mini-")
      ? s
      : {
          ...s,
          connectNulls: false,
          [indexKey]: !comparison.sameScale && s.id === secondary ? axes.length : 0,
        },
  );
  if (comparison.sameScale) return { ...options, series };
  const first = {
    ...axes[0],
    name: labels[0],
    min: undefined,
    max: undefined,
    interval: undefined,
    nameGap: 40,
    scale: true,
  };
  const opposite = vertical
    ? first.position === "right"
      ? "left"
      : "right"
    : first.position === "top"
      ? "bottom"
      : "top";
  const second = {
    ...first,
    id: "explore-secondary-scale",
    name: labels[1],
    position: opposite,
    splitLine: { show: false },
  } as XAXisComponentOption;
  return { ...options, [dimension]: [first, ...axes.slice(1), second], series };
}
