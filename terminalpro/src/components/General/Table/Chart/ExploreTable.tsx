import type { GetRowIdParams, SuppressKeyboardEventParams } from "ag-grid-community";
import {
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWidgetContext, WidgetContext } from "~/components/Widget.context";
import { WidgetTransactionContext } from "~/components/WidgetTransaction.context";
import type { WidgetT } from "~/components/types";
import { useWidgetUpdates } from "~/components/widgetSync/useWidgetUpdates";
import type { SelectionView } from "~/lib/exploration/selection";
import { AgGridProvider, Table, useAgGridContext } from "../hooks/useTableContext";
import { ChartViewElement } from "./AgChartView";
import { ExploreInspector } from "./ExploreInspector";
import { ExploreLinkContext, useExploreLinks } from "./ExploreLinks";
import { ExplorePanels } from "./ExplorePanels";
import { PersonalContext, SavePersonal } from "./ExplorePersonal";
import { ResearchActions } from "./ExploreResearch";
import { JourneyEditorActions, useJourneyInitial } from "./JourneyEditor";
import { useJourneyWorkspace } from "./JourneyWorkspace";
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
function activatesSourceRow(event: Event | null | undefined) {
  return (
    event instanceof KeyboardEvent &&
    (event.key === "Enter" || event.key === " ") &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    event.target instanceof HTMLElement &&
    event.target.getAttribute("role") === "gridcell"
  );
}

const defaultColDef = {
  suppressKeyboardEvent: ({ editing, event }: SuppressKeyboardEventParams) => {
    if (editing || !activatesSourceRow(event)) return false;
    event.preventDefault();
    return true;
  },
  sortable: true,
  filter: true,
  minWidth: 90,
  initialWidth: 124,
  cellRenderer: null,
};
// The reducer maintains grid state and chart transactions, without a dashboard write target.
const localOnly = () => {};

function EditorOpener() {
  const { widget, updateWidget } = useWidgetContext();
  const opener = useRef<HTMLButtonElement>(null);
  const expanded = widget.storage?.chartSettingsOpen;
  useLayoutEffect(() => {
    if (!expanded) opener.current?.focus();
  }, [expanded]);
  if (expanded || !updateWidget) return null;
  return (
    <button
      type="button"
      ref={opener}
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

function useExploreWidget(
  initialColumns: string[],
  initialFamily: "line" | "groupedColumn",
) {
  const uuid = useId();
  const initialJourney = useJourneyInitial();
  const personal = useContext(PersonalContext)?.initial;
  const saved = initialJourney ?? personal;
  const [initial] = useState<WidgetT>(() => ({
    id: uuid,
    name: "Exploration",
    type: "table",
    exportable: false,
    storage: {
      chartView: { enabled: true },
      chartSettingsOpen: true,
      chartModel: {
        chartType: saved?.family ?? initialFamily,
        cellRange: {
          columns: saved?.columns ?? initialColumns,
          rowStartIndex: null,
          rowEndIndex: null,
        },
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
  const resetButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (reset > 0) resetButton.current?.focus();
  }, [reset]);
  const resetControl = (
    <button ref={resetButton} type="button" onClick={() => setReset((n) => n + 1)}>
      Reset analysis
    </button>
  );
  return (
    <ExploreSession
      key={JSON.stringify([selection.revision, reset])}
      selection={selection}
      resetControl={resetControl}
    />
  );
}

function ExploreSession({
  selection,
  resetControl,
}: {
  selection: SelectionView;
  resetControl: ReactNode;
}) {
  const subject = useJourneyWorkspace()?.step.selection.subject;
  const { rowData, columnDefs, initialColumns, initialFamily, openingNotice } = useMemo(
    () => projectExploreTable(selection.rows, subject),
    [selection.rows, subject],
  );
  const { context, transactions } = useExploreWidget(initialColumns, initialFamily);
  const initialJourney = useJourneyInitial();
  const personal = useContext(PersonalContext)?.initial;
  const saved = initialJourney ?? personal;
  return (
    <WidgetContext.Provider value={context}>
      <WidgetTransactionContext.Provider value={transactions}>
        <Table>
          {!saved && openingNotice && <p role="status">{openingNotice}</p>}
          <ExplorePanes
            selection={selection}
            resetControl={resetControl}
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
  resetControl,
  rowData,
  columnDefs,
}: {
  selection: SelectionView;
  resetControl: ReactNode;
} & Pick<ReturnType<typeof projectExploreTable>, "rowData" | "columnDefs">) {
  const personal = useContext(PersonalContext)?.initial;
  const savedFilters = (useJourneyInitial() ?? personal)?.filters;
  const journey = useJourneyWorkspace();
  const initialKeys = useRef(journey?.step.snapshot.selectedKeys);
  const inheritedMark =
    (journey?.page ?? journey?.rootEditor.current)?.markSelected ?? journey?.step.selection.origin === "mark";
  const links = useExploreLinks(selection, inheritedMark);
  const { gridRef, gridState, updateAgGrid } = useAgGridContext();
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
      <div className="explore-analysis">
        <EditorOpener />
        <span role="status">
          {links.view.included} included · {selection.excluded + links.view.excluded}{" "}
          excluded
        </span>
        {resetControl}
        {journey && <JourneyEditorActions links={links} />}
        <SavePersonal selection={selection} />
        <ResearchActions
          key={JSON.stringify([links.view.revision, links.inspection?.binding.markId])}
          rows={links.inspection?.rows ?? links.view.rows}
          count={links.view.included}
          inspection={links.inspection}
        />
        {links.excluded && (
          <span role="status">The inspected observation was excluded.</span>
        )}
      </div>
      <ExplorePanels
        chart={<ChartViewElement />}
        source={
          <>
            <h3>Source observations</h3>
            <div
              data-journey-grid={journey?.step.id}
              className="explore-grid"
              style={{
                flexBasis: 105 + Math.min(links.view.included, 30) * 32,
              }}
            >
              <AgGridProvider
                onFirstDataRendered={
                  journey
                    ? () => updateAgGrid({ displayRevision: (n) => (n ?? 0) + 1 })
                    : undefined
                }
                onGridReady={({ api }) => {
                  if (savedFilters) api.setFilterModel(savedFilters);
                  const keys = initialKeys.current;
                  if (!selection.inspector && keys?.length === 1)
                    links.selectRow(links.view, keys[0]);
                }}
                rowData={rowData}
                columnDefs={columnDefs}
                {...tableProps}
                onFilterChanged={({ api }) => links.filter(api)}
                onSortChanged={({ api }) => links.filter(api)}
                onCellKeyDown={({ event, node }) => {
                  if (!activatesSourceRow(event) || node.id === undefined) return;
                  links.selectRow(links.view, node.id);
                }}
                onRowClicked={({ node }) => {
                  if (node.id !== undefined) links.selectRow(links.view, node.id);
                }}
                defaultColDef={defaultColDef}
              />
            </div>
            <ExploreInspector inspection={links.inspection} label={links.label} />
          </>
        }
      />
    </ExploreLinkContext.Provider>
  );
}
