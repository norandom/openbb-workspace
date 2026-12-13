import type { GridApi } from "ag-grid-community";
import { type RefObject, useLayoutEffect, useMemo, useState } from "react";
import type { EvidenceLifecycle } from "~/lib/companyResearch/financialEnvelope";
import { ExploreEntry, useReopenSource } from "./Chart/ExploreEntry";
import {
  FRED_WIDGET,
  fredSelection,
  fredSource,
  useFredAcquisition,
} from "./fredExploration";
import { useAgGridContext } from "./hooks";
export const tableRowSelection = {
  mode: "multiRow",
  checkboxes: false,
  headerCheckbox: false,
  enableClickSelection: true,
} as const;

export function captureTableReturn(api: GridApi | undefined, pane: HTMLElement | null) {
  const cell = api?.getFocusedCell();
  const id = cell && api?.getDisplayedRowAtIndex(cell.rowIndex)?.id;
  const scroll = Array.from(
    pane?.querySelectorAll<HTMLElement>(
      ".ag-body-viewport, .ag-center-cols-viewport",
    ) ?? [],
  ).map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));
  return () => {
    if (!api || api.isDestroyed()) return;
    const index = id != null ? api.getRowNode(id)?.rowIndex : null;
    if (cell && index != null) api.setFocusedCell(index, cell.column.getColId());
    for (const { element, top, left } of scroll) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
  };
}

export function useTableRevision(api?: GridApi) {
  const [revision, changed] = useState(0);
  useLayoutEffect(() => {
    if (!api || api.isDestroyed()) return;
    const sync = () => changed((value) => value + 1);
    const events = ["modelUpdated", "selectionChanged", "cellFocused"] as const;
    for (const event of events) api.addEventListener(event, sync);
    sync();
    return () => {
      if (!api.isDestroyed())
        for (const event of events) api.removeEventListener(event, sync);
    };
  }, [api]);
  return revision;
}

function visibleFredRows(api: GridApi, rows: readonly Record<string, unknown>[]) {
  const indices: number[] = [];
  const selected = api.getSelectedNodes().length > 0;
  let matched = true;
  api.forEachNodeAfterFilterAndSort((node) => {
    if (selected && !node.isSelected()) return;
    const index = node.sourceRowIndex;
    if (rows[index]?.date !== node.data?.date) matched = false;
    indices.push(index);
  });
  return matched ? indices : [];
}

export function FredActions({
  lifecycle,
  pane,
}: {
  lifecycle: EvidenceLifecycle;
  pane: RefObject<HTMLElement | null>;
}) {
  const reopened = useReopenSource();
  const saved = reopened?.widget === FRED_WIDGET ? reopened : undefined;
  const { evidence, research, error } = useFredAcquisition(saved, lifecycle);
  const { gridRef } = useAgGridContext();
  const api = gridRef.current?.api;
  const revision = useTableRevision(api);
  const meta =
    evidence?.metadata.status === "known" ? evidence.metadata.value : undefined;
  const source = useMemo(() => meta && fredSource(meta), [meta]);
  const selection = useMemo(() => {
    if (!source || !evidence || (!saved && (!api || api.isDestroyed()))) return;
    const cell = saved ? undefined : api?.getFocusedCell()?.column.getColId();
    const fields = source.symbol.split(",");
    const field = cell && fields.includes(cell) ? cell : fields[0];
    const indices = saved
      ? evidence.originalRows.map((_, index) => index)
      : visibleFredRows(api!, evidence.originalRows);
    return fredSelection(evidence, field, indices);
  }, [source, evidence, saved, api, revision]);
  if (error) return <span role="alert">{error}</span>;
  if (!selection || !source || !research)
    return (
      <button
        className="qopenbb-explore-entry"
        type="button"
        disabled
        title="No verified FRED observations selected"
      >
        Explore
      </button>
    );
  const { ref } = selection.rows[0];
  let start = ref.period;
  let end = ref.period;
  for (const {
    ref: { period },
  } of selection.rows) {
    if (period < start) start = period;
    if (period > end) end = period;
  }
  const unitWords = ref.unit.toUpperCase().split(/[^A-Z]+/);
  const currency =
    ref.currency && !unitWords.includes(ref.currency.toUpperCase())
      ? ref.currency
      : null;
  return (
    <div className="qopenbb-fred-selection">
      <span>
        {ref.instrument} · FRED / {ref.institution} ·{" "}
        {[currency, ref.unit, ref.frequency, ref.basis].filter(Boolean).join(" · ")}
      </span>
      <span>
        {start === end ? start : `${start} – ${end}`} · {selection.included} included ·{" "}
        {selection.excluded} excluded
      </span>
      <ExploreEntry
        frame={{
          title: "Explore FRED observations",
          selection,
          cutoff: source.cutoff,
          research,
        }}
        source={source}
        savedTarget={!!saved}
        captureReturn={() => captureTableReturn(api, pane.current)}
      />
    </div>
  );
}
