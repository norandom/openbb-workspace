import type { SelectionView, SourceRow } from "./selection";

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

export type ExportFile = { scope: string; scale: string };
export type PlotExport = (
  view: SelectionView,
  filters: unknown,
  signal: AbortSignal,
) => Promise<ExportFile>;
