import type { EChartsOption } from "echarts";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { EChartsHost } from "~/components/General/Table/Chart/echarts/EChartsHost";
import type { CalendarProjection, CalendarRow } from "~/lib/eventsDocuments/calendar";
import type { CalendarField } from "~/lib/eventsDocuments/evidence";
import type {
  ChartDisplay,
  ChartMeasure,
  Choices,
} from "~/lib/eventsDocuments/selection";
import { type Finding, formatVariance } from "~/lib/eventsDocuments/variance";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import type { SourceRow } from "~/lib/exploration/selection";
import { evidenceLink } from "~/lib/exploration/specialist";
import { useThemeStore } from "~/lib/state/theme";
import { labels, measures, rowTitle, units } from "./earningsPresentation";
import type { ReleaseIdentity } from "./releaseIdentity";

const chartNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2,
});
function chartOptions(
  row: CalendarRow,
  measure: ChartMeasure,
  display: ChartDisplay,
  theme: "light" | "dark",
  observations?: SourceRow[],
  selection?: CalendarField,
): EChartsOption {
  const { fields, unit } = measures[measure];
  const color = theme === "dark" ? "#e1e6ef" : "#263044";
  const gridColor = theme === "dark" ? "#2a3846" : "#cbd8e4";
  const palette = theme === "dark" ? ["#51d6dc", "#ffb648"] : ["#007a85", "#a15c00"];
  const data = fields.flatMap((field, index) => {
    const mark = row.fields[field].mark;
    const observation = observations?.find((o) => o.ref.field === field);
    if (observations && !observation) return [];
    return mark
      ? [
          {
            id: observation?.ref.rowId,
            name: labels[field],
            value: [index, mark.plotValue],
            mark,
            itemStyle: {
              color: palette[index],
              borderColor: color,
              borderWidth: selection === field ? 2 : 0,
            },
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
  observations,
  select,
  selection,
}: {
  row: CalendarRow;
  measure: ChartMeasure;
  display: ChartDisplay;
  observations?: SourceRow[];
  select?: (field: CalendarField) => void;
  selection?: CalendarField;
}) {
  const theme = useThemeStore((state) => state.theme);
  const revision = useRef(0);
  const [failedRevision, setFailedRevision] = useState<number>();
  const request = useMemo(
    () => ({
      options: chartOptions(row, measure, display, theme, observations, selection),
      revision: ++revision.current,
    }),
    [row, measure, display, theme, observations, selection],
  );
  return (
    <figure aria-label={`${measures[measure].unit} chart · ${rowTitle(row)}`}>
      {failedRevision === request.revision && (
        <p role="alert">Chart unavailable. See the reported figures table.</p>
      )}
      <EChartsHost
        {...request}
        onDatumSelect={(id) => {
          const field = measures[measure].fields.find((f) =>
            observations?.some((o) => o.ref.rowId === id && o.ref.field === f),
          );
          if (field) select?.(field);
        }}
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

const SpecialistEntry = lazy(async () => ({
  default: (await import("~/components/General/Table/Chart/SpecialistEntry"))
    .SpecialistEntry,
}));

export type Release = {
  identity?: ReleaseIdentity;
  projection: CalendarProjection;
  replay?: SpecialistSource;
};
type Measure = keyof typeof measures;

function releaseRows(
  row: CalendarRow,
  measure: Measure,
  identity: ReleaseIdentity,
  release: Release,
): SourceRow[] {
  return measures[measure].fields.flatMap((field, index) => {
    const { mark, unit, currency, scale } = row.fields[field];
    if (!mark || (index === 1 && !identity.estimateEligible)) return [];
    const { receipt } = release.projection;
    const { scope } = receipt;
    const declaredUnit =
      receipt.httpStatus === 200 && receipt.evidence.metadata.value.fields[field]?.unit;
    const basis = [labels[field], `published ${identity.publishedAt ?? "unknown"}`];
    if (index === 1) basis.push(`estimate vintage ${identity.estimateVintage}`);
    if (scale === null) basis.push("unscaled source figure · provider scale unknown");
    const ref = {
      source: scope.provider,
      dataset: scope.dataset,
      instrument: row.symbol,
      field,
      period: row.reportDate,
      basis: basis.join(" · "),
      unit: declaredUnit || "unknown",
      ...(identity.estimateEligible &&
      declaredUnit === (measure === "eps" ? "currency_per_share" : "currency") &&
      declaredUnit === unit &&
      currency &&
      /^[A-Z]{3}$/.test(currency) &&
      scale &&
      scale > 0
        ? { releaseId: identity.id }
        : {}),
      currency,
      scale: String(scale ?? 1),
      revision: identity.revision,
      rowId: JSON.stringify([identity.id, field]),
    };
    return [
      {
        ref,
        amount: mark.exactText,
        sourceLink: identity.sourceLink ?? evidenceLink(ref),
      },
    ];
  });
}

export function ReleaseMeasure({
  row,
  measure,
  release,
  display,
  select,
  selection,
}: {
  row: CalendarRow;
  measure: Measure;
  release: Release;
  display: Choices["charts"];
  select: (field: CalendarField) => void;
  selection?: CalendarField;
}) {
  const identity = release.identity;
  if (!identity) return null;
  const rows = releaseRows(row, measure, identity, release);
  if (!rows.length) return null;
  const { start_date: start, end_date: end } =
    release.projection.receipt.scope.query.parameters;
  const field = `${measure}.${row.reportDate}.${row.ordinal}`;
  const source: SpecialistSource = {
    widget: "events_documents_story",
    edition: "live",
    symbol: row.symbol,
    field,
    start,
    end,
    cutoff: identity.cutoff,
  };
  const replay = release.replay;
  return (
    <div>
      <MeasureChart
        row={row}
        measure={measure}
        display={display[measure]}
        observations={rows}
        selection={selection}
        select={select}
      />
      <p>
        FMP · {row.symbol} · {row.reportDate}
      </p>
      <Suspense fallback={null}>
        <SpecialistEntry
          rows={rows}
          source={source}
          title={`${row.symbol} · ${measures[measure].title} · ${rowTitle(row)}`}
          savedTarget={
            replay?.widget === source.widget &&
            replay.symbol === source.symbol &&
            replay.edition === source.edition &&
            replay.field === field &&
            replay.start === start &&
            replay.end === end
          }
        />
      </Suspense>
    </div>
  );
}
