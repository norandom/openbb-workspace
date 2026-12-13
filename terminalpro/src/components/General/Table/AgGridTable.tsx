import "./chartSourceTable.css";
import type { GridApi } from "ag-grid-community";
import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import DraggableCard from "~/components/DraggableCard";
import { HideOnResize } from "~/components/DraggableCard/SetLoadingOnResize";
import { AdvancedSelect } from "~/components/NewAdvancedSelect";
import { useWidgetContext } from "~/components/Widget.context";
import ObservationInspector from "~/components/Widgets/CompanyResearch/ObservationInspector";
import { FINANCIAL_RATIOS } from "~/components/Widgets/Equity/ComparisonAnalysis/constants";
import { useStateReducer } from "~/hooks/useStateReducer";
import type { EvidenceLifecycle } from "~/lib/companyResearch/financialEnvelope";
import { useShallowThemeStore } from "~/lib/state/theme";
import { cn } from "~/lib/utils";
import { getContextMenuItems, onPivotModeChanged } from "./AgGridUtils";
import { ChartViewButton, ChartViewElement } from "./Chart/AgChartView";
import { ExploreEntry, useReopenSource } from "./Chart/ExploreEntry";
import useChartOptions, {
  useChartToolPanelAction,
} from "./Chart/hooks/useChartOptions";
import {
  FRED_WIDGET,
  fredSelection,
  fredSource,
  useFredAcquisition,
} from "./fredExploration";
import {
  AgGridProvider,
  useAgExportFuncs,
  useAgGridContext,
  useColumnVisibility,
  useQuickActionsSettings,
} from "./hooks";
import type { AgGridEvents } from "./hooks/types";
import { PeriodParams, useWidgetParamsPositions } from "./NavBar/QueryParams";
import TableSettings from "./SubMenus/TableSettings";

import { type AgGridTableState, useGetTableData } from "./useTableData";

export { useGetTableData } from "./useTableData";

const fredRowSelection = {
  mode: "multiRow",
  checkboxes: false,
  headerCheckbox: false,
  enableClickSelection: true,
} as const;

function captureFredReturn(api: GridApi | undefined, pane: HTMLElement | null) {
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

function useFredGrid(api?: GridApi) {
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
  const revision = useFredGrid(api);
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
        captureReturn={() => captureFredReturn(api, pane.current)}
      />
    </div>
  );
}

const DISPLAY_CURRENCY_WIDGETIDS = [
  "insider_trading",
  "stock_ownership",
  "dividend_payment",
  "analyst_consensus",
];

export default function AgGridTable() {
  const { updateWidget, widget, widgetFromJSON } = useWidgetContext();

  const fred = String(widget.widgetId) === FRED_WIDGET;
  const pane = useRef<HTMLDivElement>(null);
  const decimalDigits = useShallowThemeStore((s) => s.decimalDigits);

  const decimalDigitsToUse = widget?.storage?.decimalDigits ?? decimalDigits;

  const [state, dispatch] = useStateReducer<AgGridTableState>({
    decimalDigitsSettings: decimalDigitsToUse,
    selectedGroup: widget?.storage?.selectedGroup ?? "liquidity",
    failingUrl: undefined,
    enableSettings: {
      enableStats: !!widget.storage?.enableStats,
      enableAdvanced: !!widget.storage?.enableAdvanced,
      enablePagination: widget.storage?.enablePagination,
      enableFormulas: !!widget.storage?.enableFormulas,
    },
  });

  const chartView = widget.storage?.chartView?.enabled;
  const paired =
    chartView &&
    (widget.storage?.showSourceTable === true ||
      widget.widgetId?.startsWith("qopenbb_gallery_"));

  const {
    rowData,
    columnDefs,
    gridOptions,
    isLoading,
    dataUpdatedAt,
    error,
    lifecycle,
    reconciliation,
  } = useGetTableData(state, dispatch);

  const quickActions = useQuickActionsSettings(widget?.storage?.transpose);

  const handleSave = useColumnVisibility(
    state.decimalDigitsSettings,
    state.enableSettings,
  );

  const contextMenuItems = useCallback(
    (params: Parameters<typeof getContextMenuItems>[0]) => {
      const enableChart =
        widget?.external ?? widgetFromJSON?.data?.table?.enableCharts ?? false;

      return getContextMenuItems(params, { enableChart, widgetId: widget?.id });
    },
    [widget?.external, widgetFromJSON?.data?.table?.enableCharts],
  );

  const showCurrency = useMemo(
    () => DISPLAY_CURRENCY_WIDGETIDS.includes(widget?.widgetId ?? ""),
    [],
  );

  const agChartViewProps = useChartOptions();
  const chartToolPanelActions = useChartToolPanelAction();

  const extraSettings = useMemo(() => {
    return [quickActions, ...(chartView ? chartToolPanelActions : [])];
  }, [chartView, quickActions, chartToolPanelActions]);

  const exportFns = useAgExportFuncs();

  const { renderRow0Params, renderBelowNavbarRows } = useWidgetParamsPositions();

  const onColumnPivotModeChanged = useCallback(
    (event: AgGridEvents) => onPivotModeChanged(event, updateWidget),
    [updateWidget],
  );

  return (
    <DraggableCard
      aiEnabled={true}
      aiData={rowData}
      failingUrl={reconciliation && lifecycle.evidence ? undefined : state.failingUrl}
      showActionsSettings={true}
      onSaveSettings={handleSave}
      settingsModalChildren={
        <TableSettings
          decimalDigitsSettings={state.decimalDigitsSettings}
          setDecimalDigitsSettings={(decimalDigitsSettings) =>
            dispatch({ decimalDigitsSettings })
          }
          enableSettings={state.enableSettings}
          setEnableSettings={(enabled) =>
            dispatch({ enableSettings: (prev) => ({ ...prev, ...enabled }) })
          }
        />
      }
      lastUpdated={dataUpdatedAt}
      loading={reconciliation && lifecycle.evidence ? false : isLoading}
      exportFns={exportFns}
      elementRightNextToTitle={renderRow0Params}
      elementBelowNavbar={renderBelowNavbarRows}
      elementNextToTitle={
        <>
          <PeriodParams />
          {widget.widgetId === "financial_ratios" && (
            <AdvancedSelect
              className="obb-parameter"
              popupWidth={200}
              label={
                FINANCIAL_RATIOS.find((r) => r.value === state.selectedGroup)?.label ??
                "Ratio"
              }
              selected={state.selectedGroup}
              onSelect={(selectedGroup) => {
                if (!selectedGroup) return;
                updateWidget?.((prev) => ({
                  ...prev,
                  storage: {
                    ...prev.storage,
                    selectedGroup: String(selectedGroup),
                  },
                }));
                dispatch({ selectedGroup: String(selectedGroup) });
              }}
              values={FINANCIAL_RATIOS as unknown as { label: string; value: string }[]}
            />
          )}
        </>
      }
      error={
        (reconciliation && lifecycle.status === "stale" ? false : error) ||
        rowData?.length === 0
      }
      extraNavbarElements={
        <>
          {(!!widget?.storage?.chartView ||
            widget?.external ||
            widgetFromJSON?.data?.table?.enableCharts) && <ChartViewButton />}
          {lifecycle && (
            <ObservationInspector
              evidence={lifecycle.evidence ?? null}
              lifecycle={lifecycle}
            />
          )}
        </>
      }
      errorMessage={
        reconciliation && !reconciliation.allowRequest
          ? (reconciliation.reason ?? "Select a company")
          : widget?.external
            ? error?.message
            : "No results found"
      }
      extraSettings={extraSettings}
    >
      {reconciliation && lifecycle.status === "stale" && (
        <p role="status" className="text-xs px-2">
          Stale data. Acquired: {lifecycle.evidence.acquiredAt ?? "unknown"}. Refresh
          failed: {lifecycle.failedAt}.
        </p>
      )}
      {reconciliation && !reconciliation.allowRequest && reconciliation.reason && (
        <p role="status" className="text-xs px-2">
          {reconciliation.reason}
        </p>
      )}
      {fred && <FredActions lifecycle={lifecycle} pane={pane} />}
      <div className={paired ? "qopenbb-chart-pair" : "contents"}>
        <div className={paired ? "qopenbb-chart-pair-layout" : "contents"}>
          {chartView && (
            <div className={paired ? "qopenbb-chart-pane" : "contents"}>
              {paired && (
                <h3 className="qopenbb-pane-heading">
                  <span>01</span>Chart
                </h3>
              )}
              <ChartViewElement />
            </div>
          )}
          <div
            ref={pane}
            className={cn("flex grow h-full", {
              "h-[calc(100%-20px)]": showCurrency && !chartView,
              "h-[calc(100%-6px)] min-h-[100px]": !(showCurrency || chartView),
              "h-0 w-0 max-h-0": chartView && !paired,
              "qopenbb-source-pane": paired,
            })}
          >
            {paired && (
              <h3 className="qopenbb-pane-heading">
                <span>02</span>Source observations
              </h3>
            )}
            <AgGridProvider
              {...(fred && { rowSelection: fredRowSelection })}
              columnDefs={columnDefs}
              rowData={rowData}
              getContextMenuItems={contextMenuItems}
              gridOptions={gridOptions}
              onColumnPivotModeChanged={onColumnPivotModeChanged}
              {...agChartViewProps}
            />
          </div>
        </div>
      </div>
      <HideOnResize>
        {showCurrency && widget.data?.mainTicker?.currency && (
          <p className="text-light-300 dark:text-light-600 text-xs mt-1">
            {`Current Currency: ${widget.data?.mainTicker?.currency}`}
          </p>
        )}
      </HideOnResize>
    </DraggableCard>
  );
}
