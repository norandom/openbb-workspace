import isEqual from "lodash.isequal";
import { useContext, type ReactNode } from "react";
import { plottedSelection } from "~/lib/exploration/exportRows";
import { reviseSelection, type SelectionView } from "~/lib/exploration/selection";
import { ExportButton, PlotExportContext } from "./ExploreExport";
import type { JourneyDestinationProps } from "./JourneyHost";
import { useJourneyWorkspace } from "./JourneyWorkspace";

export function JourneyExport({
  entry,
  plan,
  readContext,
  view,
  children,
}: Pick<JourneyDestinationProps, "entry" | "readContext"> & {
  plan: Pick<JourneyDestinationProps["plan"], "accessRevision" | "destination">;
  view: SelectionView;
  children: ReactNode;
}) {
  const { step, page } = useJourneyWorkspace()!;
  const { selection, research, exportPlotted } = entry.frame;
  const signal = research.signal;
  const current = () => {
    const grant = readContext();
    return (
      !signal.aborted &&
      grant.accessRevision === plan.accessRevision &&
      !!grant.localAccess[plan.destination]?.available
    );
  };
  if (
    entry.source.widget !== "qopenbb_market_monitor" ||
    page?.nativeOwner ||
    !exportPlotted ||
    view.openingRevision !== selection.openingRevision
  )
    return (
      <PlotExportContext.Provider value={undefined}>
        {children}
      </PlotExportContext.Provider>
    );
  const run: typeof exportPlotted = async (marks, filters, caller) => {
    if (!current() || marks.openingRevision !== view.openingRevision)
      throw Error("Branch changed.");
    const index = new Map(view.rows.map((row) => [row.ref.rowId, row]));
    const selected = plottedSelection(marks, index, filters);
    const origin = new Map(selection.rows.map((row) => [row.ref.rowId, row]));
    const stamped = new Map(step.stamp.rows.map((ref) => [ref.rowId, ref]));
    for (const id of selected.rowIds) {
      const row = index.get(id)!;
      if (
        row.ref.revision !== step.stamp.revision ||
        !isEqual(origin.get(id), row) ||
        !isEqual(stamped.get(id), row.ref)
      )
        throw Error("Branch evidence changed.");
    }
    return exportPlotted(marks, filters, AbortSignal.any([signal, caller]));
  };
  return (
    <PlotExportContext.Provider value={{ run, signal, current, useInspection: true }}>
      {children}
    </PlotExportContext.Provider>
  );
}

export function BranchRowExport({ view }: { view: SelectionView }) {
  const grant = useContext(PlotExportContext);
  if (!grant || !view.rows.length) return null;
  const ids = view.rows.map((row) => row.ref.rowId);
  return (
    <ExportButton
      key={JSON.stringify([view.openingRevision, view.rows])}
      label="Export selected observations"
      current={grant.current}
      prepare={(signal) => {
        const selected = reviseSelection(view, {
          rows: view.rows,
          rowIds: ids,
          bindings: view.rows.map(({ ref }) => ({
            markId: ref.rowId,
            refs: [ref],
            method: null,
          })),
        });
        if (selected.status !== "ready") throw Error("Invalid branch selection.");
        return grant.run(selected, {}, signal);
      }}
    />
  );
}
