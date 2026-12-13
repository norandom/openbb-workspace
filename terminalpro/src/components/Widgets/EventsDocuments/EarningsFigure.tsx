import type { EChartsOption } from "echarts";
import { useMemo, useRef, useState } from "react";
import { EChartsHost } from "~/components/General/Table/Chart/echarts/EChartsHost";
import type { CalendarRow } from "~/lib/eventsDocuments/calendar";
import type { ChartDisplay, ChartMeasure } from "~/lib/eventsDocuments/selection";
import { type Finding, formatVariance } from "~/lib/eventsDocuments/variance";
import { useThemeStore } from "~/lib/state/theme";
import { labels, measures, rowTitle, units } from "./earningsPresentation";

const chartNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2,
});
function chartOptions(
  row: CalendarRow,
  measure: ChartMeasure,
  display: ChartDisplay,
  theme: "light" | "dark",
): EChartsOption {
  const { fields, unit } = measures[measure];
  const color = theme === "dark" ? "#e1e6ef" : "#263044";
  const gridColor = theme === "dark" ? "#2a3846" : "#cbd8e4";
  const palette = theme === "dark" ? ["#51d6dc", "#ffb648"] : ["#007a85", "#a15c00"];
  const data = fields.flatMap((field, index) => {
    const mark = row.fields[field].mark;
    return mark
      ? [
          {
            name: labels[field],
            value: [index, mark.plotValue],
            mark,
            itemStyle: { color: palette[index] },
            tooltip: {
              formatter: `${rowTitle(row)}\nReceipt ${mark.generation} · ordinal ${mark.ordinal} · ${mark.field}\n${labels[field]}: ${mark.exactText}\n${units(row.fields[field])}`,
            },
          },
        ]
      : [];
  });
  return {
    animation: false,
    textStyle: { color },
    tooltip: { trigger: "item", renderMode: "richText", confine: true },
    grid: { containLabel: true, left: 8, right: 12, top: 30, bottom: 8 },
    xAxis: {
      type: "category",
      data: ["Actual", "Estimate"],
      boundaryGap: true,
      axisLabel: { color },
    },
    yAxis: {
      type: "value",
      name: unit,
      nameTextStyle: { align: "left" },
      axisLabel: { color, formatter: (value: number) => chartNumber.format(value) },
      splitLine: { lineStyle: { color: gridColor } },
    },
    // Keep a reported zero visible at the baseline; missing fields have no data item.
    series: [
      display === "bar"
        ? {
            type: "bar",
            data,
            encode: { x: 0, y: 1 },
            barMaxWidth: 48,
            barMinHeight: 2,
          }
        : { type: "scatter", data, encode: { x: 0, y: 1 }, symbolSize: 10 },
    ],
  };
}

export function MeasureChart({
  row,
  measure,
  display,
}: {
  row: CalendarRow;
  measure: ChartMeasure;
  display: ChartDisplay;
}) {
  const theme = useThemeStore((state) => state.theme);
  const revision = useRef(0);
  const [failedRevision, setFailedRevision] = useState<number>();
  const request = useMemo(
    () => ({
      options: chartOptions(row, measure, display, theme),
      revision: ++revision.current,
    }),
    [row, measure, display, theme],
  );
  return (
    <figure aria-label={`${measures[measure].unit} chart · ${rowTitle(row)}`}>
      {failedRevision === request.revision && (
        <p role="alert">Chart unavailable. See the reported figures table.</p>
      )}
      <EChartsHost
        {...request}
        className="h-44 w-full"
        onError={() => setFailedRevision(request.revision)}
      />
    </figure>
  );
}

export function Variance({
  row,
  measure,
  finding,
  message,
}: {
  row: CalendarRow;
  measure: ChartMeasure;
  finding?: Finding;
  message?: string;
}) {
  if (!finding?.value)
    return (
      <p className="events-review-variance">
        Variance withheld · {finding?.reason ?? message}
      </p>
    );
  const [actual, estimate] = measures[measure].fields;
  return (
    <div className="events-review-variance">
      <p className="font-semibold">
        {finding.outcome} · {formatVariance(finding.value)}
      </p>
      <p className="text-ds-text-caption">
        Actual {row.fields[actual].mark?.exactText} − FMP estimate{" "}
        {row.fields[estimate].mark?.exactText} = {finding.value}
        {" · "}
        {units(row.fields[actual])}
      </p>
      <details>
        <summary className="cursor-pointer">
          Model calculation and independent check
        </summary>
        <p>{finding.formula}</p>
        <p>{finding.reference}</p>
      </details>
    </div>
  );
}
