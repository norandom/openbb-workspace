import type { ReactNode } from "react";
import { useState } from "react";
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
  const [config, setConfig] = useState({
    chart_type: "line" as "line" | "bar",
    x_axis: "date" as const,
    y_axis: projection.axis,
    series: projection.series.map(({ id }) => id),
  });
  const selected = rows.filter(({ ref }) => config.series.includes(seriesKey(ref)));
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
