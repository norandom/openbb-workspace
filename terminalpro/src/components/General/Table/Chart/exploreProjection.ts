import type { ColDef } from "ag-grid-community";
import { alignSeries, seriesKey } from "~/lib/exploration/alignment";
import type { SourceRow } from "~/lib/exploration/selection";

const identifiers = [
  ["period", "Period"],
  ["instrument", "Instrument"],
  ["field", "Field"],
  ["source", "Provider"],
  ["dataset", "Dataset"],
  ["institution", "Originating institution"],
  ["basis", "Basis"],
  ["frequency", "Frequency"],
  ["unit", "Units"],
  ["currency", "Currency"],
  ["scale", "Scale"],
  ["revision", "Source revision"],
  ["rowId", "Row ID"],
] as const;

function openingChart(rows: readonly SourceRow[], keys: string[]) {
  const pair = keys.length === 2 ? alignSeries(rows, keys, rows, true) : undefined;
  const selected = pair?.status === "ready" ? keys : keys.slice(0, 1);
  const primary = rows.filter((row) => seriesKey(row.ref) === keys[0]);
  const frequency = primary[0]?.ref.frequency?.toLowerCase();
  const discrete =
    (pair?.status === "ready" ? pair.dates.length : primary.length) === 1 ||
    ["annual", "quarterly", "discrete_quarter", "full_year"].includes(frequency ?? "");
  return {
    initialFamily: discrete ? ("groupedColumn" as const) : ("line" as const),
    initialColumns: ["period", ...selected],
    openingNotice:
      pair?.status === "unavailable"
        ? `Opening with one series. ${pair.reason}`
        : keys.length > 2
          ? "Opening with the first measure. Select series in Set Up to compare."
          : undefined,
  };
}

export function projectExploreTable(rows: readonly SourceRow[]) {
  const series = new Map<string, ColDef>();
  const rowData = rows.map((sourceRow) => {
    const { ref } = sourceRow;
    const key = seriesKey(ref);
    if (!series.has(key)) {
      series.set(key, {
        colId: key,
        headerName: [ref.instrument, ref.source, ref.field, ref.unit].join(" · "),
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
    ...openingChart(rows, [...series.keys()]),
  };
}
