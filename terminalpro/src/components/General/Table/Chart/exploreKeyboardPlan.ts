import type { BarSeriesOption, EChartsOption, LineSeriesOption } from "echarts";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import type { LinkedKeyboardPlan } from "./echarts/chartKeyboardTypes";

/** Bound options supply the same revision-scoped datum IDs that ECharts emits on click. */
export function exploreKeyboardPlan(
  ready: ApplicationChartReady | undefined,
  options: EChartsOption,
): LinkedKeyboardPlan | undefined {
  if (ready?.kind !== "cartesian") return;
  const { columns, rows } = ready.snapshot;
  const position = ready.editor.axes.category.fields.value.position;
  const categoryOnX = position === "bottom" || position === "top";
  const plotted = options.series as (LineSeriesOption | BarSeriesOption)[];
  const series = plotted.flatMap((item) => {
    const id = String(item.id);
    const column = columns.find((c) => c.id === id);
    if (!column || !item.data) return [];
    const points = item.data.map((datum, index) => {
      if (
        !datum ||
        typeof datum !== "object" ||
        !("id" in datum) ||
        typeof datum.id !== "string"
      )
        return null;
      const row = rows[index];
      const value = row?.values[id];
      if (!row || value == null) return null;
      const x = Array.isArray(datum.value)
        ? Number(datum.value[0])
        : categoryOnX
          ? index
          : value;
      return { id: datum.id, x, label: [row.category, column.label, value].join(", ") };
    });
    return [{ id, name: String(item.name), points }];
  });
  return {
    kind: "linked-cartesian",
    label: "Chart observations",
    horizontalBars: !categoryOnX && plotted[0]?.type === "bar",
    series,
  };
}
