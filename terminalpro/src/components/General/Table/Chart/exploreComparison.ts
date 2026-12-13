import {
  alignSeries,
  type SeriesAlignment,
  seriesKey,
  unavailable,
} from "~/lib/exploration/alignment";
import type { SourceRow } from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import {
  sessionBaseline,
  sessionRange,
  sessionSetup,
} from "./application/applicationSessionSelection";
import type {
  ApplicationSessionInputs,
  ApplicationSessionState,
} from "./application/applicationSessionTypes";
import type { ApplicationChartFamily } from "./application/comboSessionTypes";
import type { SetupSelection } from "./application/setupTypes";
import type { SessionResult } from "./application/types";
import type { ChartStorageOutput } from "./compatibility/legacyTypes";
import type { ChartSnapshot } from "./compatibility/snapshotTypes";

type Inputs = ApplicationSessionInputs<ApplicationChartFamily>;
type Project = (
  storage: ChartStorageOutput,
  inputs: Inputs,
  state: ApplicationSessionState,
) => SessionResult<ApplicationChartReady>;

function compareCapture(
  capture: ChartSnapshot,
  source: readonly SourceRow[],
  setup: SetupSelection,
  allowSingleRelease: boolean,
) {
  if (setup.aggFunc || setup.switchCategorySeries)
    return unavailable(
      "A comparison requires original observations. Aggregation and rebasing require a verified method.",
    );
  if (setup.categoryId !== "period")
    return unavailable("Select Period to compare observations by exact date.");
  const byId = new Map(source.map((r) => [r.ref.rowId, r]));
  const rows: SourceRow[] = [];
  for (const point of capture.rows) {
    const row = byId.get(point.id);
    if (!row) return unavailable("A chart observation no longer matches its source.");
    const key = seriesKey(row.ref);
    if (!setup.seriesIds.includes(key)) continue;
    if (point.category !== row.ref.period || point.values[key] !== Number(row.amount))
      return unavailable("A chart observation no longer matches its source.");
    rows.push(row);
  }
  return alignSeries(rows, setup.seriesIds, source, allowSingleRelease);
}

function alignedCapture(
  capture: ChartSnapshot,
  comparison: Extract<SeriesAlignment, { status: "ready" }>,
  keys: readonly string[],
): ChartSnapshot {
  const rows = comparison.dates.map(({ period, left, right }) => ({
    id: period,
    category: period,
    values: {
      [keys[0]]: left ? Number(left.amount) : null,
      [keys[1]]: right ? Number(right.amount) : null,
    },
  }));
  return { ...capture, selectedColumnIds: [capture.categoryColumnId, ...keys], rows };
}

function comparisonDisplay(
  display: Inputs["display"],
  comparison: Extract<SeriesAlignment, { status: "ready" }>,
): Inputs["display"] {
  const dates = new Map(comparison.dates.map((date) => [date.period, date]));
  const [left, right] = comparison.series.map((row) => seriesKey(row.ref));
  return {
    ...display,
    observationText: (rowId, columnId) => {
      const date = dates.get(rowId);
      if (columnId === left) return date?.left?.amount;
      if (columnId === right) return date?.right?.amount;
    },
  };
}

/** Only the rendering projection receives aligned rows. Editor transactions retain the grid capture. */
export function projectExploreComparison(
  storage: ChartStorageOutput,
  inputs: Inputs,
  state: ApplicationSessionState,
  capture: ChartSnapshot,
  sources: readonly SourceRow[],
  project: Project,
) {
  let setup: SetupSelection;
  try {
    const context = { inputs, local: state.local };
    setup = sessionSetup(
      sessionBaseline(storage, context).model,
      sessionRange(storage, context),
      context,
    );
  } catch {
    return project(storage, inputs, state);
  }
  const grouped = inputs.family === "groupedColumn" || inputs.family === "groupedBar";
  if (setup.seriesIds.length === 1 && (grouped || inputs.family === "line")) {
    const [key] = setup.seriesIds;
    const ids = new Set(
      sources.filter((row) => seriesKey(row.ref) === key).map((row) => row.ref.rowId),
    );
    const rows = capture.rows.filter((row) => ids.has(row.id));
    return project(storage, inputs, { ...state, capture: { ...capture, rows } });
  }
  if (
    grouped &&
    (setup.categoryId !== "period" ||
      setup.aggFunc ||
      setup.switchCategorySeries ||
      setup.seriesIds.length > 2)
  )
    return project(storage, inputs, state);
  const comparison = compareCapture(capture, sources, setup, grouped);
  const frame =
    comparison.status === "ready"
      ? { ...state, capture: alignedCapture(capture, comparison, setup.seriesIds) }
      : state;
  const scoped =
    comparison.status === "ready"
      ? { ...inputs, display: comparisonDisplay(inputs.display, comparison) }
      : inputs;
  const result = project(storage, scoped, frame);
  if (result.status !== "ready") return result;
  const { value } = result;
  if (value.kind !== "cartesian" && value.kind !== "xy" && value.kind !== "heatmap")
    return result;
  return { ...result, value: { ...value, comparison } };
}
