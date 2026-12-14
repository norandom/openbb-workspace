import isEqual from "lodash.isequal";
import {
  reviseSelection,
  type Inspection,
  type SelectionView,
  type SourceRow,
} from "./selection";

export type ExportSelection = {
  viewRevision: string;
  rowIds: string[];
  filters: unknown;
  excludedCount: number;
  filterExcludedCount: number;
};

export function plottedSelection(
  marks: SelectionView,
  opening: ReadonlyMap<string, SourceRow>,
  filters: unknown,
): ExportSelection {
  const rowIds: string[] = [];
  const seen = new Set<string>();
  for (const binding of marks.bindings) {
    const proof = marks.inspect({
      kind: "inspect",
      revision: marks.revision,
      markId: binding.markId,
    });
    if (proof.status !== "ready" || !proof.rows.length)
      throw Error("Missing plotted observation.");
    for (const row of proof.rows) {
      const id = row.ref.rowId;
      if (seen.has(id) || JSON.stringify(row) !== JSON.stringify(opening.get(id)))
        throw Error("Ambiguous plotted observation.");
      seen.add(id);
      rowIds.push(id);
    }
  }
  if (!rowIds.length) throw Error("No plotted observations.");
  return {
    rowIds,
    filters: structuredClone(filters),
    viewRevision: marks.revision,
    excludedCount: opening.size - rowIds.length,
    filterExcludedCount: opening.size - marks.rows.length,
  };
}

export function inspectedExport(
  marks: SelectionView,
  source: SelectionView,
  inspected: Extract<Inspection, { status: "ready" }>,
): SelectionView {
  const proof = source.inspect({
    kind: "inspect",
    revision: source.revision,
    markId: inspected.binding.markId,
  });
  if (
    source.openingRevision !== marks.openingRevision ||
    proof.status !== "ready" ||
    !isEqual(proof.binding, inspected.binding) ||
    !isEqual(proof.rows, inspected.rows) ||
    !isEqual(proof.derivation, inspected.derivation)
  )
    throw Error("The inspected observation changed.");
  const rows = new Map(marks.rows.map((row) => [row.ref.rowId, row]));
  const plotted = new Set(plottedSelection(marks, rows, null).rowIds);
  if (
    !proof.rows.every(
      (row) => plotted.has(row.ref.rowId) && isEqual(row, rows.get(row.ref.rowId)),
    )
  )
    throw Error("The inspected observations are outside the plot.");
  const subset = reviseSelection(marks, {
    rows: marks.rows,
    rowIds: [...rows.keys()],
    bindings: [proof.binding],
    derivations: proof.derivation ? [proof.derivation] : [],
  });
  if (subset.status !== "ready" || subset.bindings.length !== 1)
    throw Error("The inspected observation is unavailable.");
  return subset;
}

export type ExportFile = { scope: string; scale: string };
export type PlotExport = (
  view: SelectionView,
  filters: unknown,
  signal: AbortSignal,
) => Promise<ExportFile>;
