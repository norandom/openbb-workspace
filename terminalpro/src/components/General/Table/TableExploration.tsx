import type { GridApi } from "ag-grid-community";
import { type RefObject, useLayoutEffect, useMemo, useState } from "react";
import type { EvidenceLifecycle } from "~/lib/companyResearch/financialEnvelope";
import { captureTable } from "~/lib/exploration/journey/capture";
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

export function captureTableReturn(
  api: GridApi | undefined,
  pane: HTMLElement | null,
  mode?: "journey",
) {
  const cell = api?.getFocusedCell();
  const row = cell && api?.getDisplayedRowAtIndex(cell.rowIndex);
  const id = row?.id;
  const data = row?.data;
  const viewports = Array.from(
    pane?.querySelectorAll<HTMLElement>(
      ".ag-body-viewport, .ag-center-cols-viewport",
    ) ?? [],
  );
  const positions = () =>
    viewports.map((element) => ({
      element,
      top: element.scrollTop,
      left: element.scrollLeft,
    }));
  const opening = positions();
  return () => {
    if (!api || api.isDestroyed()) return;
    const target = id != null ? api.getRowNode(id) : undefined;
    const index = target?.rowIndex;
    const now = api.getFocusedCell();
    const original =
      cell && target?.data === data && index != null
        ? { ...cell, rowIndex: index }
        : undefined;
    const moved =
      now &&
      (!cell ||
        now.rowIndex !== cell.rowIndex ||
        now.column !== cell.column ||
        now.rowPinned !== cell.rowPinned);
    const focus = mode === "journey" && moved ? now : original;
    if (!focus) return false;
    const offsets = mode === "journey" ? positions() : opening;
    api.setFocusedCell(focus.rowIndex, focus.column.getColId(), focus.rowPinned);
    for (const { element, top, left } of offsets) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
    return true;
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

function visibleFredRows(
  api: GridApi,
  rows: readonly Record<string, unknown>[],
  fields: string[],
) {
  const indices: number[] = [];
  const selected = api.getSelectedNodes().length > 0;
  let matched = true;
  api.forEachNodeAfterFilterAndSort((node) => {
    if (selected && !node.isSelected()) return;
    const index = node.sourceRowIndex;
    if (
      !node.data ||
      !rows[index] ||
      rows[index].date !== node.data.date ||
      fields.some((key) => rows[index][key] !== node.data[key])
    )
      matched = false;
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
      : visibleFredRows(api!, evidence.originalRows, fields);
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
        capture={captureTable(
          selection,
          source,
          source.symbol.includes(",")
            ? api?.getFocusedCell()?.column.getColId()
            : ref.field,
        )}
        source={source}
        savedTarget={!!saved}
        captureReturn={(mode) => captureTableReturn(api, pane.current, mode)}
      />
    </div>
  );
}
