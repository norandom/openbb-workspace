import type { GetRowIdParams } from "ag-grid-community";
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WidgetT } from "~/components/types";
import { useWidgetContext, WidgetContext } from "~/components/Widget.context";
import { WidgetTransactionContext } from "~/components/WidgetTransaction.context";
import { useWidgetUpdates } from "~/components/widgetSync/useWidgetUpdates";
import type { SelectionView } from "~/lib/exploration/selection";
import { AgGridProvider, Table, useAgGridContext } from "../hooks/useTableContext";
import { ChartViewElement } from "./AgChartView";
import { ExploreInspector } from "./ExploreInspector";
import { ExploreLinkContext, useExploreLinks } from "./ExploreLinks";
import { projectExploreTable } from "./exploreProjection";

const tableProps = {
  rowSelection: {
    mode: "multiRow",
    checkboxes: false,
    headerCheckbox: false,
    enableClickSelection: false,
  } as const,
  suppressCsvExport: true,
  suppressExcelExport: true,
  getRowId: ({ data }: GetRowIdParams) => data.rowId,
};
const defaultColDef = {
  sortable: true,
  filter: true,
  minWidth: 105,
  cellRenderer: null,
};
// The reducer maintains grid state and chart transactions, without a dashboard write target.
const localOnly = () => {};

function EditorOpener() {
  const { widget, updateWidget } = useWidgetContext();
  if (widget.storage?.chartSettingsOpen) return null;
  return (
    <button
      type="button"
      onClick={() =>
        updateWidget((previous) => ({
          ...previous,
          storage: { ...previous.storage, chartSettingsOpen: true },
        }))
      }
    >
      Open chart editor
    </button>
  );
}

function useExploreWidget(initialColumns: string[]) {
  const uuid = useId();
  const [initial] = useState<WidgetT>(() => ({
    id: uuid,
    name: "Exploration",
    type: "table",
    exportable: false,
    storage: {
      chartView: { enabled: true },
      chartSettingsOpen: true,
      chartModel: {
        chartType: "line",
        cellRange: { columns: initialColumns, rowStartIndex: null, rowEndIndex: null },
      },
    },
  }));
  const owner = useWidgetUpdates({
    props: { uuid, contextOverride: { widget: initial } },
    initial,
    storeUpdateWidget: localOnly,
  });
  const widgetRef = useRef(owner.widget);
  widgetRef.current = owner.widget;
  const getWidget = useCallback(() => widgetRef.current, []);
  return {
    context: {
      uuid,
      widget: owner.widget,
      updateWidget: owner.submit,
      getWidget,
      widgetRef,
      isPreview: true,
    },
    transactions: owner.transactions,
  };
}

export function ExploreTable({ selection }: { selection: SelectionView }) {
  const [reset, setReset] = useState(0);
  return (
    <ExploreSession
      key={JSON.stringify([selection.revision, reset])}
      selection={selection}
      onReset={() => setReset((n) => n + 1)}
    />
  );
}

function ExploreSession({
  selection,
  onReset,
}: {
  selection: SelectionView;
  onReset: () => void;
}) {
  const { rowData, columnDefs, initialColumns } = useMemo(
    () => projectExploreTable(selection.rows),
    [selection.rows],
  );
  const { context, transactions } = useExploreWidget(initialColumns);
  return (
    <WidgetContext.Provider value={context}>
      <WidgetTransactionContext.Provider value={transactions}>
        <Table>
          <ExplorePanes
            selection={selection}
            onReset={onReset}
            rowData={rowData}
            columnDefs={columnDefs}
          />
        </Table>
      </WidgetTransactionContext.Provider>
    </WidgetContext.Provider>
  );
}

function ExplorePanes({
  selection,
  onReset,
  rowData,
  columnDefs,
}: {
  selection: SelectionView;
  onReset: () => void;
} & Pick<ReturnType<typeof projectExploreTable>, "rowData" | "columnDefs">) {
  const links = useExploreLinks(selection);
  const { gridRef, gridState } = useAgGridContext();
  useLayoutEffect(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed() || !gridState?.gridReady) return;
    api.deselectAll();
    const nodes = links.inspection?.rows.flatMap((row) => {
      const node = api.getRowNode(row.ref.rowId);
      return node ? [node] : [];
    });
    if (nodes?.length) api.setNodesSelected({ nodes, newValue: true });
  }, [links.inspection, gridRef, gridState?.gridReady]);
  return (
    <ExploreLinkContext.Provider value={links}>
      <EditorOpener />
      <div className="flex items-center gap-3">
        <span role="status">
          {links.view.included} included · {selection.excluded + links.view.excluded}{" "}
          excluded
        </span>
        <button type="button" onClick={onReset}>
          Reset analysis
        </button>
        {links.excluded && (
          <span role="status">The inspected observation was excluded.</span>
        )}
      </div>
      <div className="qopenbb-explore-panes grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[5fr_3fr]">
        <section aria-label="Chart" className="min-w-0 min-h-80">
          <ChartViewElement />
        </section>
        <section
          aria-label="Source observations"
          className="flex min-w-0 min-h-64 flex-col"
        >
          <h3>Source observations</h3>
          <div className="min-h-0 flex-1">
            <AgGridProvider
              rowData={rowData}
              columnDefs={columnDefs}
              {...tableProps}
              onFilterChanged={({ api }) => links.filter(api)}
              onSortChanged={({ api }) => links.filter(api)}
              onRowClicked={({ node }) => {
                if (node.id !== undefined) links.selectRow(links.view, node.id);
              }}
              defaultColDef={defaultColDef}
            />
          </div>
          <ExploreInspector inspection={links.inspection} label={links.label} />
        </section>
      </div>
    </ExploreLinkContext.Provider>
  );
}
