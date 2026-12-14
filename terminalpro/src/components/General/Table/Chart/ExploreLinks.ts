import type { GridApi } from "ag-grid-community";
import { createContext, useCallback, useMemo, useRef, useState } from "react";
import {
  type Inspection,
  type MarkBinding,
  reviseSelection,
  type SelectionView,
} from "~/lib/exploration/selection";

export type ReadyInspection = Extract<Inspection, { status: "ready" }>;
export const rowMark = (id: string) => JSON.stringify(["observation", id]);

function subset(opening: SelectionView, rowIds: string[], previous?: ReadyInspection) {
  const bindings: MarkBinding[] = opening.rows.map(({ ref }) => ({
    markId: rowMark(ref.rowId),
    refs: [ref],
    method: null,
  }));
  if (previous && !bindings.some((b) => b.markId === previous.binding.markId))
    bindings.push(previous.binding);
  const projection = reviseSelection(opening, {
    rows: opening.rows,
    rowIds,
    bindings,
    derivations: previous?.derivation ? [previous.derivation] : [],
  });
  if (projection.status !== "ready") throw new Error(projection.reason);
  return projection;
}

type State = {
  view: SelectionView;
  inspection: ReadyInspection | null;
  excluded: boolean;
  inspectedAs: "row" | "mark" | "inherited-mark";
  filters: string;
  label?: string;
};

function inspect(view: SelectionView, markId: string) {
  return view.inspect({ kind: "inspect", revision: view.revision, markId });
}

export function useExploreLinks(opening: SelectionView, inheritedMark = false) {
  const [state, setState] = useState<State>(() => ({
    view: subset(
      opening,
      opening.rows.map(({ ref }) => ref.rowId),
      opening.inspector ?? undefined,
    ),
    inspection: opening.inspector,
    excluded: false,
    inspectedAs: inheritedMark && opening.inspector ? "inherited-mark" : "row",
    filters: "{}",
  }));
  const current = useRef(state);
  const commit = useCallback((next: State) => {
    current.current = next;
    setState(next);
  }, []);
  const filter = useCallback(
    (api: GridApi) => {
      const rowIds: string[] = [];
      api.forEachNodeAfterFilterAndSort((node) => {
        if (node.id !== undefined) rowIds.push(node.id);
      });
      const old = current.current;
      const filters = JSON.stringify(api.getFilterModel());
      if (
        filters === old.filters &&
        rowIds.length === old.view.rows.length &&
        rowIds.every((id, i) => id === old.view.rows[i].ref.rowId)
      )
        return;
      const view = subset(opening, rowIds, old.inspection ?? undefined);
      const retained = old.inspection && inspect(view, old.inspection.binding.markId);
      const inspection = retained?.status === "ready" ? retained : null;
      const visible = new Set(rowIds);
      commit({
        ...old,
        filters,
        view,
        inspection,
        excluded: Boolean(
          old.inspection?.rows.some(({ ref }) => !visible.has(ref.rowId)),
        ),
      });
    },
    [opening, commit],
  );
  const selectRow = useCallback(
    (view: SelectionView, id: string) => {
      const old = current.current;
      if (view !== old.view) return;
      const inspection = inspect(old.view, rowMark(id));
      if (inspection.status === "ready")
        commit({
          ...old,
          inspection,
          excluded: false,
          inspectedAs: "row",
          label: undefined,
        });
    },
    [commit],
  );
  const selectMark = useCallback(
    (view: SelectionView, inspection: ReadyInspection, label?: string) => {
      if (current.current.view !== view) return;
      commit({
        ...current.current,
        inspection,
        excluded: false,
        inspectedAs: "mark",
        label,
      });
    },
    [commit],
  );
  const reconcile = useCallback(
    (view: SelectionView, marks?: SelectionView) => {
      const old = current.current;
      if (view !== old.view || old.inspectedAs !== "mark" || !old.inspection) return;
      const retained = marks && inspect(marks, old.inspection.binding.markId);
      if (retained?.status !== "ready")
        commit({ ...old, inspection: null, excluded: false, inspectedAs: "row" });
    },
    [commit],
  );
  return useMemo(
    () => ({
      ...state,
      openingRows: opening.rows,
      isCurrent: () => current.current === state,
      filter,
      selectRow,
      selectMark,
      reconcile,
    }),
    [state, opening.rows, filter, selectRow, selectMark, reconcile],
  );
}
export const ExploreLinkContext = createContext<ReturnType<
  typeof useExploreLinks
> | null>(null);
