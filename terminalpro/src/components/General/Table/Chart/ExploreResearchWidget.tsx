import type { ReactNode } from "react";
import { useLayoutEffect, useState } from "react";
import { useJourneyWorkspace } from "./JourneyWorkspace";
import { ResearchStoryChart } from "~/components/Widgets/ResearchStoryChart";
import { DatedEvidence } from "~/components/Widgets/ResearchStoryEvidence";
import { seriesKey } from "~/lib/exploration/alignment";
import {
  type ResearchChartProjection,
  type ResearchWidget,
  researchChart,
} from "~/lib/exploration/research";
import type { SourceRow } from "~/lib/exploration/selection";

type Props = {
  widget: ResearchWidget;
  rows: readonly SourceRow[];
  cutoff: string;
  next: (rows: readonly SourceRow[]) => ReactNode;
};

function EvidenceTable({ rows }: Pick<Props, "rows">) {
  return (
    <DatedEvidence
      label="Selected source observations"
      columns={[
        "Row ID",
        "Instrument",
        "Field",
        "Period",
        "Exact amount",
        "Unit",
        "Currency",
        "Scale",
        "Basis",
        "Source",
        "Institution",
        "Dataset",
        "Revision",
        "Frequency",
      ]}
      rows={rows.map(({ ref, amount }) => [
        ref.rowId,
        ref.instrument,
        ref.field,
        ref.period,
        amount,
        ref.unit,
        ref.currency ?? "—",
        ref.scale,
        ref.basis,
        ref.source,
        ref.institution ?? "—",
        ref.dataset,
        ref.revision,
        ref.frequency ?? "—",
      ])}
    />
  );
}

function Chart({
  rows,
  cutoff,
  next,
  projection,
}: Omit<Props, "widget"> & {
  projection: Extract<ResearchChartProjection, { status: "ready" }>;
}) {
  const workspace = useJourneyWorkspace();
  const saved =
    workspace?.step.destination === "research-chart"
      ? workspace.step.snapshot
      : undefined;
  const [config, setConfig] = useState({
    chart_type: (saved?.chart === "groupedColumn" ? "bar" : "line") as "line" | "bar",
    x_axis: "date" as const,
    y_axis: projection.axis,
    series: projection.series
      .map(({ id }) => id)
      .filter((id) => !saved?.chart || saved.axes.y.includes(id)),
  });
  const selected = rows.filter(({ ref }) => config.series.includes(seriesKey(ref)));
  useLayoutEffect(() => {
    if (!workspace || !saved) return;
    workspace.capture.current = () => ({
      chart: config.chart_type === "bar" ? "groupedColumn" : "line",
      axes: { x: config.x_axis, y: config.series },
      selectedKeys: selected.map((r) => r.ref.rowId),
    });
    return () => {
      workspace.capture.current = undefined;
    };
  });
  return (
    <>
      <ResearchStoryChart
        label="Research chart"
        caption={`${rows[0].ref.basis} · ${rows[0].ref.unit} · Cutoff ${cutoff}`}
        config={config}
        series={projection.series}
        readOnly={false}
        onChange={(change) => setConfig((current) => ({ ...current, ...change }))}
      />
      <EvidenceTable rows={selected} />
      {next(selected)}
    </>
  );
}

export function ExploreResearchWidget({ widget, rows, cutoff, next }: Props) {
  if (widget === "dated-evidence")
    return (
      <>
        <EvidenceTable rows={rows} />
        {next(rows)}
      </>
    );
  const projection = researchChart(rows);
  if (projection.status === "unavailable")
    return <p role="status">{projection.reason}</p>;
  return <Chart projection={projection} rows={rows} cutoff={cutoff} next={next} />;
}
