import { createContext, useContext } from "react";
import { captureRows, captureView } from "~/lib/exploration/journey/capture";
import type { Inputs, Selection, Subject } from "~/lib/exploration/journey/types";
import {
  createSelection,
  type Inspection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";

export type BranchSource = {
  selection: Selection;
  view: SelectionView;
  owner?: string;
  choice?: "chart-editor";
};
export function branchSource(
  subject: Subject,
  inputs: Inputs,
  view: SelectionView,
  rows: readonly SourceRow[],
  owner?: string,
  inspection?: Extract<Inspection, { status: "ready" }> | null,
): BranchSource | undefined {
  const first = rows[0]?.ref;
  if (!first) return;
  const capture = captureRows(
    inspection ? "mark" : rows.length === 1 ? "table-row" : "range",
    subject,
    rows.map((r) => r.ref),
    {
      ...inputs,
      unit: first.unit,
      currency: first.currency,
      scale: first.scale,
      basis: first.basis,
      frequency: first.frequency ?? null,
    },
    inspection
      ? { kind: "mark", key: inspection.binding.markId }
      : { kind: "row", key: first.rowId },
  );
  if (!capture) return;
  let opening = view;
  if (inspection) {
    const marked = createSelection({
      revision: view.revision,
      rows: view.rows,
      rowIds: rows.map((r) => r.ref.rowId),
      bindings: [inspection.binding],
      derivations: inspection.derivation ? [inspection.derivation] : [],
    });
    if (marked.status !== "ready") return;
    const verified = marked.inspect({
      kind: "inspect",
      revision: marked.revision,
      markId: inspection.binding.markId,
    });
    if (verified.status !== "ready") return;
    opening = { ...marked, inspector: verified };
  }
  const selected = captureView(opening, capture);
  if (selected) return { selection: capture.selection, view: selected, owner };
}
export const JourneyBranchContext = createContext<
  ((source: BranchSource) => void) | null
>(null);
export const useJourneyBranch = () => useContext(JourneyBranchContext);
