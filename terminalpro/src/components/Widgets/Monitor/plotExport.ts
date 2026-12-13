import isEqual from "lodash.isequal";
import { type PlotExport, plottedSelection } from "~/lib/exploration/exportRows";
import type { MonitorRequest } from "~/lib/monitor/contract";
import { monitorTransport } from "~/lib/monitor/transport";
import { requireMatch } from "./amounts";
import { verifiedGuide } from "./guide";
import type { Observation } from "./recompute";
import { scopedExport } from "./selectionExport";
import type { monitorOpening } from "./Tables";

// Acquisition timestamps and receipt IDs can change on an independently authorized read.
function edition({
  acquired: _acquired,
  receipts: _receipts,
  ...evidence
}: Observation) {
  return evidence;
}

export function monitorPlotExport(
  opening: NonNullable<ReturnType<typeof monitorOpening>>,
  request: MonitorRequest,
  scope: AbortSignal,
): PlotExport {
  return async (marks, filters, caller) => {
    const signal = AbortSignal.any([scope, caller]);
    signal.throwIfAborted();
    requireMatch(marks.openingRevision === opening.selection.openingRevision);
    const selection = plottedSelection(marks, opening.index, filters);
    const req = structuredClone(request);
    const { useAuthStore } = await import("~/lib/state/auth");
    const owner = useAuthStore.getState().user;
    const token = () =>
      useAuthStore.getState().user === owner ? owner?.token : undefined;
    requireMatch(token());
    const transport = monitorTransport(token);
    const fresh = await transport.evaluate(req, signal);
    requireMatch(fresh.revision === opening.revision);
    const evidence = new Map(fresh.observations.map((o) => [o.key, o]));
    for (const [id, original] of opening.originals) {
      const row = evidence.get(id);
      requireMatch(row && isEqual(edition(original), edition(row)));
    }
    await verifiedGuide(fresh.guide_sha256);
    signal.throwIfAborted();
    const raw = await transport.export(
      {
        request: req,
        scope: req.scope,
        expected_revision: fresh.revision,
        scale: opening.scale,
      },
      signal,
    );
    signal.throwIfAborted();
    requireMatch(token());
    return scopedExport(selection, opening.scale, fresh, req, raw);
  };
}
