import type { ColDef } from "ag-grid-community";
import type { ObservationRef, SourceRow } from "~/lib/exploration/selection";

export function seriesKey(ref: ObservationRef) {
  return JSON.stringify([
    ref.source,
    ref.dataset,
    ref.instrument,
    ref.field,
    ref.basis,
    ref.unit,
    ref.currency,
    ref.scale,
    ref.revision,
    ...(ref.institution ? [ref.institution] : []),
  ]);
}

const identifiers = [
  ["period", "Period"],
  ["instrument", "Instrument"],
  ["field", "Field"],
  ["source", "Provider"],
  ["dataset", "Dataset"],
  ["institution", "Originating institution"],
  ["basis", "Basis"],
  ["unit", "Units"],
  ["currency", "Currency"],
  ["scale", "Scale"],
  ["revision", "Source revision"],
  ["rowId", "Row ID"],
] as const;

export function projectExploreTable(rows: readonly SourceRow[]) {
  const series = new Map<string, ColDef>();
  const rowData = rows.map((sourceRow) => {
    const { ref } = sourceRow;
    const key = seriesKey(ref);
    if (!series.has(key)) {
      series.set(key, {
        colId: key,
        headerName: [ref.instrument, ref.field, ref.unit].join(" · "),
        chartDataType: "series",
        type: "numericColumn",
        initialWidth: 155,
        cellDataType: "number",
        filter: "agNumberColumnFilter",
        valueGetter: ({ data }) =>
          data?.seriesKey === key ? Number(data.sourceRow.amount) : null,
        valueFormatter: ({ value, data }) =>
          value == null ? "" : data.sourceRow.amount,
      });
    }
    return { ...ref, sourceLink: sourceRow.sourceLink, sourceRow, seriesKey: key };
  });
  const columns = identifiers.map(
    ([field, headerName]): ColDef => ({
      field,
      headerName,
      cellDataType: "text",
      ...(field === "period" || field === "instrument"
        ? { chartDataType: "category" }
        : {}),
    }),
  );
  const [period, ...metadata] = columns;
  return {
    rowData,
    columnDefs: [
      period,
      ...series.values(),
      ...metadata,
      { field: "sourceLink", headerName: "Source link" },
    ],
    initialColumns: ["period", ...Array.from(series.keys()).slice(0, 1)],
  };
}
