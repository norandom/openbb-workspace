import type { readChartPalette } from "./chartPalette";
import type { EChartsOption, LineSeriesOption } from "echarts";
import type { MonitorRequest, Snapshot } from "~/lib/monitor/contract";
import { type Display, matchesDisplay, type project } from "./display";

export function instrumentLabel(id: string | null) {
  if (!id) return "None";
  const [provider, series, symbol] = id.split(":");
  if (provider === "fred" && series) return series;
  if (provider === "fmp" && symbol) return symbol;
  return id;
}

export type Projection = ReturnType<typeof project>;
export type Point = { id: string; display: Display };
export function historyPoints(
  projection: Projection,
  req: MonitorRequest,
  revision: string,
) {
  const {
    selected,
    comparison,
    window: { start, end },
  } = req;
  const ids = comparison ? [selected, comparison] : [selected];
  const levels = projection.levels.filter(({ mark }) => mark.instrument === selected);
  const indexed = projection.results.filter(
    ({ mark }) =>
      mark.scope === "comparison" &&
      mark.measure === "indexed" &&
      ids.includes(mark.instrument),
  );
  const rows =
    comparison && ids.every((id) => indexed.some((d) => d.mark.instrument === id))
      ? indexed
      : levels;
  return rows
    .filter(
      ({ mark }) =>
        mark.revision === revision &&
        mark.observed.slice(0, 10) >= start &&
        mark.observed.slice(0, 10) <= end,
    )
    .sort(
      (a, b) =>
        a.mark.observed.localeCompare(b.mark.observed) ||
        ids.indexOf(a.mark.instrument) - ids.indexOf(b.mark.instrument),
    )
    .map((display) => ({
      id: JSON.stringify([
        req.generation,
        display.evaluation_id,
        display.mark,
        display.scale,
      ]),
      display,
    }));
}

function datum(point: Point, selected: string) {
  const { id, display } = point;
  return {
    id,
    value: display.coordinate,
    name: display.mark.observed,
    label: { show: false, formatter: display.label },
    tooltip: { formatter: () => display.tooltip },
    symbolSize: selected === id ? 12 : 7,
  };
}

export function checkedDatum(point: Point, item: ReturnType<typeof datum>) {
  const { id, display } = point;
  return (
    id === item.id &&
    matchesDisplay(display, {
      ...display,
      coordinate: item.value,
      label: item.label.formatter,
      tooltip: item.tooltip.formatter(),
      mark: { ...display.mark, observed: item.name },
    })
  );
}

export type Calendars = Snapshot["calendars"];
export function historyCalendars(points: Point[], ids: string[], calendars: Calendars) {
  return ids.map((id) => {
    const row = points
      .find((p) => p.display.mark.instrument === id)
      ?.display.sources.at(-1);
    return calendars.find(
      (c) =>
        c.key === row?.calendar && c.zone === row.zone && c.cadence === row.cadence,
    );
  });
}
function historyDates(points: Point[], ids: string[], calendars: Calendars) {
  const observed = points.map((p) => p.display.mark.observed);
  const dates = new Set(observed);
  const sessions = historyCalendars(points, ids, calendars).map(
    (c) => new Set(c?.sessions),
  );
  // Compare only scheduled common sessions. Unknown calendars imply no extra dates.
  for (const date of sessions[0] ?? []) {
    if (
      date > observed[0] &&
      date < observed.at(-1)! &&
      sessions.every((s) => s.has(date))
    )
      dates.add(date);
  }
  return [...dates].sort();
}

export function historyOptions(
  points: Point[],
  selected: string,
  palette: ReturnType<typeof readChartPalette>,
  calendars: Calendars = [],
): EChartsOption | undefined {
  const ids = [...new Set(points.map((p) => p.display.mark.instrument))];
  const dates = historyDates(points, ids, calendars);
  const series: LineSeriesOption[] = [];
  for (const id of ids) {
    const byDate = new Map(
      points
        .filter((p) => p.display.mark.instrument === id)
        .map((p) => [p.display.mark.observed, p]),
    );
    const data: (ReturnType<typeof datum> | "-")[] = [];
    for (const date of dates) {
      const point = byDate.get(date);
      if (!point) {
        data.push("-");
        continue;
      }
      const item = datum(point, selected);
      if (!checkedDatum(point, item)) return;
      data.push(item);
    }
    series.push({
      type: "line",
      name: instrumentLabel(id),
      symbol: series.length ? "diamond" : "circle",
      showAllSymbol: true,
      lineStyle: { width: 2, type: series.length ? "dashed" : "solid" },
      data,
    });
  }
  return {
    animation: false,
    color: [palette.evidence, palette.stage],
    grid: { left: 8, right: 8, top: 12, bottom: 3, containLabel: true },
    tooltip: {
      ...palette.tooltip,
      trigger: "item",
      renderMode: "richText",
      confine: true,
    },
    xAxis: {
      type: "category",
      data: dates,
      boundaryGap: dates.length === 1,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: palette.boundary } },
      axisLabel: {
        color: palette.label,
        hideOverlap: true,
        alignMinLabel: "left",
        alignMaxLabel: "right",
        interval: (i) => i === 0 || i === dates.length - 1,
      },
    },
    yAxis: {
      type: "value",
      position: "right",
      scale: true,
      splitNumber: 3,
      axisLabel: { color: palette.label, hideOverlap: true },
      splitLine: { lineStyle: { color: palette.divider } },
    },
    series,
  };
}
