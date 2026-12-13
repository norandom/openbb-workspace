import type { BarSeriesOption, EChartsOption, LineSeriesOption } from "echarts";
import type { MarkBinding, SelectionView } from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import type { LinkedKeyboardPlan } from "./echarts/chartKeyboardTypes";

/** Bound options supply the same revision-scoped datum IDs that ECharts emits on click. */
export function exploreKeyboardPlan(
  ready: ApplicationChartReady | undefined,
  options: EChartsOption,
  bindings: ReadonlyMap<string, (MarkBinding | null)[]>,
  view: SelectionView,
): LinkedKeyboardPlan | undefined {
  const amounts = new Map(view.rows.map((row) => [row.ref.rowId, row.amount]));
  if (ready?.kind === "heatmap" || ready?.kind === "xy") {
    const series = (options.series as LineSeriesOption[]).flatMap((item) => {
      const marks = bindings.get(String(item.id));
      if (!marks || !item.data) return [];
      const points = item.data.map((datum, i) => {
        const mark = marks[i];
        if (
          !mark ||
          !datum ||
          typeof datum !== "object" ||
          !("id" in datum) ||
          typeof datum.id !== "string" ||
          !("value" in datum) ||
          !Array.isArray(datum.value)
        )
          return null;
        const values = datum.value;
        return {
          id: datum.id,
          x: Number(values[0]),
          label: [
            mark.refs[0].period,
            ...mark.refs.map((ref) =>
              [ref.instrument, ref.unit, amounts.get(ref.rowId)].join(" "),
            ),
          ].join(", "),
        };
      });
      return [{ id: String(item.id), name: String(item.name), points }];
    });
    return {
      kind: "linked-cartesian",
      label: "Chart observations",
      horizontalBars: false,
      series,
    };
  }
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
      const refs = bindings.get(id)?.[index]?.refs;
      const text = refs?.length === 1 ? amounts.get(refs[0].rowId) : undefined;
      return {
        id: datum.id,
        x,
        label: [row.category, column.label, text ?? value].join(", "),
      };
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
